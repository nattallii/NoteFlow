import uuid
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from music21.note import Note, Rest

from app.core.exceptions import conflict, forbidden, not_found
from app.models.score import Score, ScoreVersion
from app.services.musicxml_service import MusicXMLService


class ScoreService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_owned_score(self, score_id: uuid.UUID, user_id: int) -> Score:
        result = await self.db.execute(select(Score).where(Score.id == score_id))
        score = result.scalar_one_or_none()
        if score is None:
            raise not_found("Score")
        if score.user_id != user_id:
            raise forbidden("Score")
        return score

    async def create_score(
        self,
        user_id: int,
        project_id: uuid.UUID,
        recognition_result_id: uuid.UUID,
        musicxml: str,
        title: str,
    ) -> Score:
        original_musicxml = musicxml
        score_obj = MusicXMLService.parse(musicxml)
        MusicXMLService.assign_stable_ids(score_obj)
        normalized = MusicXMLService.serialize(score_obj)
        metadata = MusicXMLService.get_metadata(score_obj)
        score_title = metadata["title"] if metadata["title"] != "Untitled score" else title

        score = Score(
            user_id=user_id,
            project_id=project_id,
            recognition_result_id=recognition_result_id,
            title=score_title,
            draft_musicxml_content=normalized,
            draft_revision=1,
        )
        self.db.add(score)
        await self.db.flush()

        version = ScoreVersion(
            score_id=score.id,
            version_number=1,
            musicxml_content=original_musicxml,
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
        await self.db.delete(score)
        await self.db.commit()

    def get_draft(self, score: Score):
        draft = MusicXMLService.parse(score.draft_musicxml_content)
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
        created_by: int,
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
        draft = MusicXMLService.validate(version.musicxml_content)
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
    ) -> int:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        element = MusicXMLService.find_element(draft, element_id)
        if not isinstance(element, Note):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Element is not a note")
        if pitch_name:
            parsed_pitch = MusicXMLService.validate_pitch(pitch_name)
            element.pitch = parsed_pitch
        if octave is not None:
            element.pitch.octave = octave
        if accidental:
            accidental_map = {
                "sharp": "sharp",
                "flat": "flat",
                "natural": "natural",
                "double-sharp": "double-sharp",
                "double-flat": "double-flat",
            }
            from music21.pitch import Pitch
            parsed = Pitch(element.pitch.name)
            parsed.octave = element.pitch.octave
            parsed.accidental = accidental_map[accidental]
            element.pitch = parsed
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
        element = MusicXMLService.find_element(draft, element_id)
        if not isinstance(element, (Note, Rest)):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Element is not a note or rest")
        if element.measure is not None:
            element.measure.remove(element)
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
    ) -> tuple[int, str]:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        part = MusicXMLService.find_part(draft, part_id)
        measure = MusicXMLService.find_measure(part, measure_number)
        parsed_pitch = MusicXMLService.validate_pitch(pitch_name)
        element = Note(parsed_pitch)
        element.duration.quarterLength = quarter_length
        element.id = f"{part.id}-m{measure_number}-note-{len(measure.recurse().notesAndRests) + 1}"
        measure.append(element)
        revision = await self.persist_draft(score, draft)
        return revision, str(element.id)

    async def add_rest(
        self,
        score: Score,
        expected_revision: int,
        measure_number: int,
        part_id: str | None,
        quarter_length: float,
    ) -> tuple[int, str]:
        self.check_revision(score, expected_revision)
        draft = self.get_draft(score)
        part = MusicXMLService.find_part(draft, part_id)
        measure = MusicXMLService.find_measure(part, measure_number)
        element = Rest(quarterLength=quarter_length)
        element.id = f"{part.id}-m{measure_number}-rest-{len(measure.recurse().notesAndRests) + 1}"
        measure.append(element)
        revision = await self.persist_draft(score, draft)
        return revision, str(element.id)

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
