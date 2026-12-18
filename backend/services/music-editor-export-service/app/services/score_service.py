import uuid
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from music21 import stream
from music21.chord import Chord
from music21.note import Note, Rest
from music21.pitch import Pitch

from app.core.exceptions import conflict, forbidden, not_found
from app.core.config import settings
from app.models.export import ExportJob
from app.models.score import Score, ScoreVersion
from app.services.musicxml_service import MusicXMLService


class ScoreService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_owned_score(
        self,
        score_id: uuid.UUID,
        user_id: int,
        for_update: bool = False,
    ) -> Score:
        query = select(Score).where(Score.id == score_id)
        if for_update:
            query = query.with_for_update()
        result = await self.db.execute(query)
        score = result.scalar_one_or_none()
        if score is None:
            raise not_found("Score")
        if score.user_id != user_id:
            raise forbidden("Score")
        return score

    async def get_guest_score(
        self,
        score_id: uuid.UUID,
        guest_session_id: str,
        for_update: bool = False,
    ) -> Score:
        query = select(Score).where(Score.id == score_id)
        if for_update:
            query = query.with_for_update()
        result = await self.db.execute(query)
        score = result.scalar_one_or_none()
        if score is None:
            raise not_found("Score")
        if score.guest_session_id != guest_session_id:
            raise forbidden("Score")
        return score

    async def create_score(
        self,
        user_id: int | None,
        project_id: uuid.UUID | None,
        recognition_result_id: uuid.UUID,
        musicxml: str,
        title: str,
        guest_session_id: str | None = None,
    ) -> Score:
        existing = await self.db.execute(
            select(Score).where(
                Score.recognition_result_id == recognition_result_id,
            )
        )
        existing_score = existing.scalar_one_or_none()
        if existing_score is not None and (
            (guest_session_id and existing_score.guest_session_id == guest_session_id)
            or (user_id is not None and existing_score.user_id == user_id)
        ):
            return existing_score

        score_obj = MusicXMLService.parse(musicxml)
        metadata = MusicXMLService.get_metadata(score_obj)
        score_title = metadata["title"] if metadata["title"] != "Untitled score" else title

        score = Score(
            user_id=user_id,
            guest_session_id=guest_session_id,
            project_id=project_id,
            recognition_result_id=recognition_result_id,
            title=score_title,
            draft_musicxml_content=musicxml,
            draft_revision=1,
            expires_at=(
                datetime.now(timezone.utc) + timedelta(minutes=settings.GUEST_SESSION_EXPIRE_MINUTES)
                if guest_session_id else None
            ),
        )
        self.db.add(score)
        await self.db.flush()

        version = ScoreVersion(
            score_id=score.id,
            version_number=1,
            musicxml_content=musicxml,
            description="Original recognized score",
            created_by=user_id,
        )
        self.db.add(version)
        await self.db.flush()
        score.current_version_id = version.id
        await self.db.commit()
        await self.db.refresh(score)
        return score

    async def list_scores(self, user_id: int) -> list[Score]:
        result = await self.db.execute(
            select(Score).where(Score.user_id == user_id).order_by(Score.created_at.desc())
        )
        return list(result.scalars().all())

    async def delete_score(self, score: Score) -> None:
        result = await self.db.execute(
            select(ExportJob).where(ExportJob.score_id == score.id)
        )
        export_jobs = list(result.scalars().all())
        for job in export_jobs:
            if job.storage_path:
                try:
                    Path(job.storage_path).unlink(missing_ok=True)
                except OSError:
                    pass
            await self.db.delete(job)
        await self.db.delete(score)
        await self.db.commit()

    async def rename_score(self, score: Score, title: str) -> Score:
        score.title = title.strip()
        score.updated_at = datetime.now(timezone.utc)
        await self.db.commit()
        await self.db.refresh(score)
        return score

    def get_draft(self, score: Score):
        draft = MusicXMLService.parse(
            score.draft_musicxml_content,
            require_notes=False,
        )
        MusicXMLService.assign_stable_ids(draft)
        return draft

    def check_revision(self, score: Score, expected_revision: int) -> None:
        if expected_revision != score.draft_revision:
            raise conflict(
                f"Revision conflict: score is at revision {score.draft_revision}, "
                f"but request expected {expected_revision}"
            )

    async def persist_draft(self, score: Score, draft) -> int:
        score.draft_musicxml_content = MusicXMLService.serialize(draft)
        score.draft_revision += 1
        score.updated_at = datetime.now(timezone.utc)
        await self.db.commit()
        await self.db.refresh(score)
        return score.draft_revision

    async def save_version(
        self,
        score: Score,
        expected_revision: int,
        description: str | None,
        created_by: int | None,
    ) -> ScoreVersion:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        normalized = MusicXMLService.serialize(draft)
        result = await self.db.execute(
            select(ScoreVersion)
            .where(ScoreVersion.score_id == score.id)
            .order_by(ScoreVersion.version_number.desc())
            .limit(1)
        )
        latest = result.scalar_one_or_none()
        version_number = (latest.version_number + 1) if latest else 1
        version = ScoreVersion(
            score_id=score.id,
            version_number=version_number,
            musicxml_content=normalized,
            description=description,
            created_by=created_by,
        )
        self.db.add(version)
        await self.db.flush()
        score.current_version_id = version.id
        score.draft_musicxml_content = normalized
        await self.db.commit()
        await self.db.refresh(version)
        await self.db.refresh(score)
        return version

    async def get_versions(self, score: Score) -> list[ScoreVersion]:
        result = await self.db.execute(
            select(ScoreVersion)
            .where(ScoreVersion.score_id == score.id)
            .order_by(ScoreVersion.version_number.asc())
        )
        return list(result.scalars().all())

    async def get_version(self, score: Score, version_id: uuid.UUID) -> ScoreVersion:
        result = await self.db.execute(
            select(ScoreVersion).where(
                ScoreVersion.id == version_id,
                ScoreVersion.score_id == score.id,
            )
        )
        version = result.scalar_one_or_none()
        if version is None:
            raise not_found("Score version")
        return version

    async def restore_version(
        self,
        score: Score,
        version: ScoreVersion,
        expected_revision: int,
    ) -> ScoreVersion:
        self.check_revision(score, expected_revision)
        draft = MusicXMLService.validate(
            version.musicxml_content,
            require_notes=False,
        )
        score.draft_musicxml_content = draft
        score.draft_revision += 1
        score.current_version_id = version.id
        await self.db.commit()
        await self.db.refresh(score)
        return version

    async def update_note(
        self,
        score: Score,
        element_id: str,
        expected_revision: int,
        pitch_name: str | None,
        octave: int | None,
        accidental: str | None,
        quarter_length: float | None,
        accidental_provided: bool = False,
    ) -> int:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        chord_tone = MusicXMLService.find_chord_tone(draft, element_id)
        element = chord_tone[0] if chord_tone else MusicXMLService.find_element(draft, element_id)
        if chord_tone:
            tone_index = chord_tone[1]
            parsed_pitch = element.pitches[tone_index]
        elif isinstance(element, Note):
            tone_index = None
            parsed_pitch = element.pitch
        else:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Element is not a note")
        if isinstance(element, Chord) and not chord_tone:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A chord tone ID is required")
        if not isinstance(element, (Note, Chord)):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Element is not a note")
        if pitch_name:
            pitch_value = (
                pitch_name
                if re.search(r"-?\d+$", pitch_name)
                else f"{pitch_name}{octave if octave is not None else parsed_pitch.octave}"
            )
            parsed_pitch = MusicXMLService.validate_pitch(pitch_value)
        if octave is not None:
            parsed_pitch.octave = octave
        if accidental_provided:
            accidental_map = {
                "sharp": "sharp",
                "flat": "flat",
                "natural": "natural",
                "double-sharp": "double-sharp",
                "double-flat": "double-flat",
            }
            parsed = Pitch(parsed_pitch.nameWithOctave)
            parsed.accidental = accidental_map[accidental] if accidental else None
            parsed_pitch = parsed
        if isinstance(element, Chord):
            pitches = list(element.pitches)
            pitches[tone_index] = parsed_pitch
            element.pitches = pitches
        else:
            element.pitch = parsed_pitch
        if quarter_length is not None:
            element.duration.quarterLength = quarter_length
        return await self.persist_draft(score, draft)

    async def delete_note_or_rest(
        self,
        score: Score,
        element_id: str,
        expected_revision: int,
    ) -> int:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        chord_tone = MusicXMLService.find_chord_tone(draft, element_id)
        element = chord_tone[0] if chord_tone else MusicXMLService.find_element(draft, element_id)
        if not isinstance(element, (Note, Rest, Chord)):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Element is not a note or rest")
        if chord_tone:
            pitches = list(element.pitches)
            del pitches[chord_tone[1]]
            if pitches:
                tone_ids = list(getattr(element, "_noteflow_tone_ids", []))
                if len(tone_ids) == len(element.pitches):
                    del tone_ids[chord_tone[1]]
                    element._noteflow_tone_ids = tone_ids
                element.pitches = pitches
                return await self.persist_draft(score, draft)
        active_site = element.activeSite
        if active_site is not None:
            active_site.remove(element)
        else:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Element has no measure")
        return await self.persist_draft(score, draft)

    async def add_note(
        self,
        score: Score,
        expected_revision: int,
        measure_number: int,
        part_id: str | None,
        pitch_name: str,
        quarter_length: float,
        position: float | None = None,
        voice_id: str | None = None,
        octave: int | None = None,
        accidental: str | None = None,
    ) -> tuple[int, str]:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        part = MusicXMLService.find_part(draft, part_id)
        measure = MusicXMLService.find_measure(part, measure_number)
        if octave is None:
            parsed_pitch = MusicXMLService.validate_pitch(pitch_name)
        else:
            base_pitch = re.sub(r"-?\d+$", "", pitch_name)
            parsed_pitch = MusicXMLService.validate_pitch(f"{base_pitch}{octave}")
        if accidental:
            parsed_pitch.accidental = {
                "sharp": "sharp",
                "flat": "flat",
                "natural": "natural",
                "double-sharp": "double-sharp",
                "double-flat": "double-flat",
            }[accidental]
        element = Note(parsed_pitch)
        element.duration.quarterLength = quarter_length
        element.id = f"{part.id}-m{measure_number}-note-{uuid.uuid4().hex}"
        self._insert_in_measure(measure, element, quarter_length, position, voice_id)
        revision = await self.persist_draft(score, draft)
        return revision, str(element.id)

    async def add_rest(
        self,
        score: Score,
        expected_revision: int,
        measure_number: int,
        part_id: str | None,
        quarter_length: float,
        position: float | None = None,
        voice_id: str | None = None,
    ) -> tuple[int, str]:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        part = MusicXMLService.find_part(draft, part_id)
        measure = MusicXMLService.find_measure(part, measure_number)
        element = Rest(quarterLength=quarter_length)
        element.id = f"{part.id}-m{measure_number}-rest-{uuid.uuid4().hex}"
        self._insert_in_measure(measure, element, quarter_length, position, voice_id)
        revision = await self.persist_draft(score, draft)
        return revision, str(element.id)

    @staticmethod
    def _insert_in_measure(measure, element, quarter_length, position, voice_id):
        voices = list(measure.getElementsByClass(stream.Voice))
        target_voice = None
        if voice_id is not None:
            target_voice = next((voice for voice in voices if str(voice.id) == str(voice_id)), None)
            if voices and target_voice is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Voice not found")
            if not voices and str(voice_id) != "1":
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Voice not found")
        elif voices:
            target_voice = next((voice for voice in voices if str(voice.id) == "1"), None)

        voice_offset = (
            float(target_voice.getOffsetInHierarchy(measure))
            if target_voice is not None
            else 0.0
        )
        target_voice_id = str(target_voice.id) if target_voice is not None else (
            str(voice_id) if voice_id is not None else "1"
        )
        existing = []
        for item in measure.recurse().notesAndRests:
            voice = item.getContextByClass(stream.Voice)
            item_voice_id = str(voice.id) if voice is not None and voice.id is not None else "1"
            if item_voice_id == target_voice_id:
                existing.append(item)

        if position is None:
            position = max(
                (
                    float(item.getOffsetInHierarchy(measure)) + float(item.duration.quarterLength)
                    for item in existing
                    if not isinstance(item, Rest)
                ),
                default=0.0,
            )
        position = float(position)
        end = position + float(quarter_length)
        bar_length = float(measure.barDuration.quarterLength)
        if end > bar_length + 0.0001:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"Element would exceed measure duration ({bar_length} quarter notes)",
            )
        overlapping_rests = []
        for item in existing:
            item_start = float(item.getOffsetInHierarchy(measure))
            item_end = item_start + float(item.duration.quarterLength)
            if position < item_end - 0.0001 and end > item_start + 0.0001:
                if isinstance(item, Rest):
                    overlapping_rests.append((item, item_start, item_end))
                    continue
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "Element overlaps another element in the selected voice",
                )

        insertion_target = target_voice or measure
        for rest, rest_start, rest_end in overlapping_rests:
            rest_site = rest.activeSite
            if rest_site is None:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "Rest has no measure",
                )
            rest_id = str(rest.id)
            site_offset = float(rest_site.getOffsetInHierarchy(measure))
            rest_site.remove(rest)
            left_length = position - rest_start
            right_length = rest_end - end
            if left_length > 0.0001:
                left_rest = Rest(quarterLength=left_length)
                left_rest.id = rest_id
                rest_site.insert(rest_start - site_offset, left_rest)
            if right_length > 0.0001:
                right_rest = Rest(quarterLength=right_length)
                right_rest.id = (
                    rest_id if left_length <= 0.0001
                    else f"{rest_id}-remainder-{uuid.uuid4().hex}"
                )
                rest_site.insert(end - site_offset, right_rest)
        insertion_target.insert(position - voice_offset, element)

    async def update_rest(
        self,
        score: Score,
        element_id: str,
        expected_revision: int,
        quarter_length: float,
    ) -> int:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        element = MusicXMLService.find_element(draft, element_id)
        if not isinstance(element, Rest):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Element is not a rest")
        element.duration.quarterLength = quarter_length
        return await self.persist_draft(score, draft)
