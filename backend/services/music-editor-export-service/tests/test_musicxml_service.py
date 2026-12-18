import uuid
from pathlib import Path
from types import SimpleNamespace
from datetime import datetime, timedelta, timezone

from music21 import chord, key, meter, note, stream
import pytest
from fastapi import HTTPException
import httpx
import jwt
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.core.config import settings
from app.models.score import Score, ScoreVersion
from app.models.export import ExportJob
from app.schemas.score import NotationNote, NotationResponse
from app.services.export_service import ExportService
from app.services.musicxml_service import MusicXMLService, MusicXMLValidationError
from app.services.score_service import ScoreService
from app.main import app
from app.core.security import get_current_principal
from app.db.session import get_db


MUSICXML = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
      </note>
      <note>
        <rest/>
        <duration>1</duration>
        <type>quarter</type>
      </note>
    </measure>
  </part>
</score-partwise>
"""


def test_musicxml_parse_validate_and_round_trip():
    validated = MusicXMLService.validate(MUSICXML)
    score = MusicXMLService.parse(validated)
    assert len(score.parts) == 1
    assert len(list(score.recurse().notesAndRests)) == 2


def test_grace_note_is_preserved_without_changing_timed_notes():
    musicxml = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
      <note id="Voice-m15-note-31"><grace slash="yes"/><pitch><step>D</step><octave>5</octave></pitch><type>eighth</type></note>
      <note id="regular"><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>
"""
    score = MusicXMLService.parse(musicxml)
    elements = list(score.recurse().notesAndRests)
    grace = elements[0]
    regular = elements[1]

    assert grace.duration.isGrace is True
    assert grace.duration.quarterLength == 0
    assert grace.duration.type == "eighth"
    assert grace.duration.slash is True
    assert regular.duration.quarterLength == 1

    notation = MusicXMLService.build_notation(score, uuid.uuid4(), 1)
    api_notation = NotationResponse.model_validate(notation).model_dump()
    grace_data = api_notation["parts"][0]["measures"][0]["elements"][0]
    assert grace_data["grace"] is True
    assert grace_data["slash"] is True
    assert grace_data["duration"] == 0
    assert grace_data["type"] == "eighth"
    assert grace_data["pitch"] == "D"
    assert grace_data["octave"] == 5

    serialized = MusicXMLService.serialize(score)
    assert '<grace slash="yes"' in serialized
    serialized_note = serialized.split('id="Voice-m15-note-31"', 1)[1].split("</note>", 1)[0]
    assert "<duration>" not in serialized_note
    round_tripped = MusicXMLService.parse(serialized)
    round_trip_grace = next(
        element for element in round_tripped.recurse().notesAndRests
        if element.duration.isGrace
    )
    assert round_trip_grace.pitch.nameWithOctave == "D5"
    assert round_trip_grace.duration.type == "eighth"
    assert round_trip_grace.duration.slash is True


def test_duplicate_source_ids_get_unique_internal_ids():
    musicxml = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
<part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
<part id="P1"><measure number="1">
<attributes><divisions>1</divisions></attributes>
<note id="duplicate"><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
<note id="duplicate"><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
</measure></part></score-partwise>"""
    score = MusicXMLService.parse(musicxml)
    MusicXMLService.assign_stable_ids(score)
    ids = [str(element.id) for element in score.recurse().notesAndRests]
    assert len(ids) == len(set(ids))


def test_notation_api_preserves_dots_and_ties_on_regular_notes():
    musicxml = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>2</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
    <note id="dotted"><pitch><step>E</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><dot/><dot/></note>
    <note id="tie-start"><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><tie type="start"/><type>quarter</type></note>
    <note id="tie-stop"><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/><type>quarter</type></note>
  </measure></part>
</score-partwise>
"""
    score = MusicXMLService.parse(musicxml)
    notation = NotationResponse.model_validate(
        MusicXMLService.build_notation(score, uuid.uuid4(), 1)
    )
    elements = notation.parts[0].measures[0].elements
    dotted = next(element for element in elements if element.id == "dotted")
    tied = [element for element in elements if element.tie]

    assert dotted.duration == 1.5
    assert dotted.dots == 2
    assert dotted.dotted is True
    assert [element.tie for element in tied] == ["start", "stop"]

    reloaded = MusicXMLService.parse(MusicXMLService.serialize(score))
    reloaded_ties = [
        element.tie.type for element in reloaded.recurse().notes
        if element.tie is not None
    ]
    assert reloaded_ties == ["start", "stop"]


def test_add_and_modify_note():
    score = MusicXMLService.parse(MUSICXML)
    MusicXMLService.assign_stable_ids(score)
    first = next(score.recurse().getElementsByClass(note.Note))
    first.pitch.octave = 5
    first.duration.quarterLength = 2
    serialized = MusicXMLService.serialize(score)
    reparsed = MusicXMLService.parse(serialized)
    modified = next(reparsed.recurse().getElementsByClass(note.Note))
    assert modified.pitch.octave == 5
    assert modified.duration.quarterLength == 2


def test_midi_export_contains_non_empty_output(monkeypatch, tmp_path):
    monkeypatch.setattr("app.services.export_service.settings.STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr("app.services.export_service.settings.EXPORT_STORAGE_DIR", str(tmp_path))
    path = ExportService.export_midi(MUSICXML, uuid.uuid4())
    assert path.is_file()
    assert path.stat().st_size > 0


def test_pdf_export_runs_musescore_headlessly(monkeypatch, tmp_path):
    monkeypatch.setattr("app.services.export_service.settings.STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr("app.services.export_service.settings.EXPORT_STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(
        "app.services.export_service.shutil.which",
        lambda executable: "/usr/bin/musescore3" if executable == "musescore3" else None,
    )
    run_options = {}

    def fake_run(command, **kwargs):
        run_options.update(kwargs)
        output_path = Path(command[command.index("-o") + 1])
        output_path.write_bytes(b"%PDF-1.4 test")
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr("app.services.export_service.subprocess.run", fake_run)

    path = ExportService.export_pdf(MUSICXML, uuid.uuid4())

    assert path.is_file()
    assert path.read_bytes().startswith(b"%PDF-")
    assert run_options["env"]["QT_QPA_PLATFORM"] == "offscreen"


def test_build_editable_notation():
    score = MusicXMLService.parse(MUSICXML)
    notation = MusicXMLService.build_notation(score, "score-123", 1)
    assert notation["score_id"] == "score-123"
    assert notation["revision"] == 1
    assert len(notation["parts"]) == 1
    assert len(notation["parts"][0]["measures"]) == 1
    elements = notation["parts"][0]["measures"][0]["elements"]
    assert [element["kind"] for element in elements] == ["note", "rest"]
    assert all(element["id"] for element in elements)
    assert [element["offset"] for element in elements] == [0.0, 1.0]
    assert all(len(element["pitch_accidentals"]) == 1 for element in elements[:1])
    assert notation["diagnostics"]["part_count"] == 1
    assert notation["diagnostics"]["measure_count"] == 1
    assert notation["diagnostics"]["note_count"] == 1
    assert notation["diagnostics"]["rest_count"] == 1


def test_notation_response_preserves_staff_assignment():
    element = MusicXMLService.build_notation(
        MusicXMLService.parse(MUSICXML), "score-123", 1
    )["parts"][0]["measures"][0]["elements"][0]
    element["staff"] = 2
    assert NotationNote(**element).model_dump()["staff"] == 2


def test_notation_carries_clef_and_signatures_between_measures():
    musicxml = """<?xml version="1.0"?>
    <score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
      <part id="P1">
        <measure number="1">
          <attributes>
            <divisions>1</divisions>
            <key><fifths>1</fifths><mode>major</mode></key>
            <time><beats>3</beats><beat-type>4</beat-type></time>
            <clef><sign>G</sign><line>2</line></clef>
          </attributes>
          <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
        </measure>
        <measure number="2">
          <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
        </measure>
        <measure number="3">
          <attributes>
            <time><beats>2</beats><beat-type>4</beat-type></time>
            <clef><sign>F</sign><line>4</line></clef>
          </attributes>
          <note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type></note>
        </measure>
      </part>
    </score-partwise>"""
    score = MusicXMLService.parse(musicxml)

    measures = MusicXMLService.build_notation(score, "score-123", 1)["parts"][0]["measures"]

    assert [measure["clef"] for measure in measures] == ["G", "G", "F"]
    assert [measure["key_signature"] for measure in measures] == ["G", "G", "G"]
    assert [measure["time_signature"] for measure in measures] == ["3/4", "3/4", "2/4"]


def test_minor_key_is_serialized_by_its_written_key_signature():
    assert MusicXMLService.key_signature_name(key.Key("A", "minor")) == "C"


def test_flat_key_signature_uses_vexflow_notation():
    assert MusicXMLService.key_signature_name(key.KeySignature(-2)) == "Bb"


def test_reject_empty_musicxml_score():
    empty = """<?xml version="1.0"?>
    <score-partwise>
      <part-list><score-part id="P1"><part-name>Empty</part-name></score-part></part-list>
      <part id="P1"><measure number="1" /></part>
    </score-partwise>"""
    with pytest.raises(MusicXMLValidationError, match="no recognized notes or chords"):
        MusicXMLService.parse(empty)


def test_accept_audiveris_musicxml_with_standard_external_doctype():
    musicxml = MUSICXML.replace(
        "<score-partwise",
        '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" '
        '"http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise',
        1,
    )

    score = MusicXMLService.parse(musicxml)

    assert [element.pitch.nameWithOctave for element in score.recurse().notes] == ["C4"]


@pytest.mark.asyncio
@pytest.mark.parametrize("guest", [False, True])
async def test_import_persists_recognized_musicxml_and_initial_score_version(guest):
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    try:
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            project_id = None if guest else uuid.uuid4()
            result_id = uuid.uuid4()
            score = await ScoreService(db).create_score(
                user_id=None if guest else 7,
                project_id=project_id,
                recognition_result_id=result_id,
                musicxml=MUSICXML,
                title="Recognized score",
                guest_session_id="guest-test" if guest else None,
            )
            stored = await db.get(Score, score.id)
            version = await db.get(ScoreVersion, score.current_version_id)
            parsed = MusicXMLService.parse(stored.draft_musicxml_content)

            assert stored.project_id == project_id
            assert stored.user_id == (None if guest else 7)
            assert stored.guest_session_id == ("guest-test" if guest else None)
            assert (stored.expires_at is not None) == guest
            assert stored.recognition_result_id == result_id
            assert stored.draft_revision == 1
            assert stored.draft_musicxml_content == MUSICXML
            assert version.version_number == 1
            assert version.created_by == (None if guest else 7)
            assert version.musicxml_content == MUSICXML
            assert [element.pitch.nameWithOctave for element in parsed.recurse().notes] == ["C4"]
            notation = MusicXMLService.build_notation(parsed, stored.id, stored.draft_revision)
            assert notation["parts"][0]["measures"][0]["elements"][0]["id"]
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_update_note_accepts_separate_pitch_and_octave_and_persists_revision():
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    try:
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=7,
                project_id=uuid.uuid4(),
                recognition_result_id=uuid.uuid4(),
                musicxml=MUSICXML,
                title="Recognized score",
            )
            draft = ScoreService(db).get_draft(score)
            target = next(draft.recurse().getElementsByClass(note.Note))
            stable_id = MusicXMLService.build_notation(draft, score.id, 1)["parts"][0]["measures"][0]["elements"][0]["id"]

            revision = await ScoreService(db).update_note(
                score,
                stable_id,
                expected_revision=1,
                pitch_name="D",
                octave=5,
                accidental="flat",
                quarter_length=2,
                accidental_provided=True,
            )

            assert revision == 2
            updated = MusicXMLService.parse(score.draft_musicxml_content)
            notes = list(updated.recurse().getElementsByClass(note.Note))
            assert len(notes) == 1
            assert notes[0].pitch.nameWithOctave == "D-5"
            assert notes[0].duration.quarterLength == 2
            updated_notation = MusicXMLService.build_notation(updated, score.id, revision)
            assert updated_notation["parts"][0]["measures"][0]["elements"][0]["id"] == stable_id

            with pytest.raises(HTTPException) as stale_revision:
                await ScoreService(db).update_note(
                    score, stable_id, 1, "C", 4, None, None
                )
            assert stale_revision.value.status_code == 409

            with pytest.raises(HTTPException) as invalid_pitch:
                await ScoreService(db).update_note(
                    score, stable_id, 2, "invalid", 4, None, None
                )
            assert invalid_pitch.value.status_code == 422
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_note_patch_endpoint_accepts_editor_payload_and_returns_persisted_xml(monkeypatch):
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    guest_session_id = "guest-patch-test"
    monkeypatch.setattr(
        settings,
        "JWT_SECRET",
        "music-editor-guest-test-secret-key-over-32-bytes",
    )

    async def override_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_db
    guest_token = jwt.encode(
        {
            "sub": guest_session_id,
            "type": "guest",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        settings.JWT_SECRET,
        algorithm=settings.JWT_ALG,
    )
    try:
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=None,
                project_id=None,
                recognition_result_id=uuid.uuid4(),
                musicxml=MUSICXML,
                title="Guest recognized score",
                guest_session_id=guest_session_id,
            )
            note_id = MusicXMLService.build_notation(
                ScoreService(db).get_draft(score), score.id, 1
            )["parts"][0]["measures"][0]["elements"][0]["id"]

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            headers={"Authorization": f"Bearer {guest_token}"},
        ) as client:
            response = await client.patch(
                f"/api/v1/scores/{score.id}/notes/{note_id}",
                json={
                    "expected_revision": 1,
                    "pitch": "D",
                    "octave": 5,
                    "accidental": "flat",
                    "quarter_length": 2,
                },
            )
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["revision"] == 2
            persisted = MusicXMLService.parse(body["musicxml"])
            updated_note = next(persisted.recurse().getElementsByClass(note.Note))
            assert updated_note.pitch.nameWithOctave == "D-5"
            assert updated_note.duration.quarterLength == 2

            add_response = await client.post(
                f"/api/v1/scores/{score.id}/notes",
                json={
                    "expected_revision": 2,
                    "measure_number": 1,
                    "part_id": "Piano",
                    "position": 3,
                    "pitch": "D",
                    "octave": 5,
                    "accidental": "sharp",
                    "quarter_length": 1,
                },
            )
            assert add_response.status_code == 201, add_response.text
            assert add_response.json()["revision"] == 3
            assert add_response.json()["element_id"]

            notation_response = await client.get(f"/api/v1/scores/{score.id}/notation")
            notation = notation_response.json()
            added_note_id = add_response.json()["element_id"]
            assert any(
                element["id"] == added_note_id
                for part in notation["parts"]
                for measure in part["measures"]
                for element in measure["elements"]
            )
            delete_response = await client.delete(
                f"/api/v1/scores/{score.id}/notes/{added_note_id}",
                params={"expected_revision": 3},
            )
            assert delete_response.status_code == 200, delete_response.text
            assert delete_response.json()["revision"] == 4
            after_delete = MusicXMLService.parse(delete_response.json()["musicxml"])
            assert len(list(after_delete.recurse().getElementsByClass(note.Note))) == 1

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            unauthorized = await client.post(
                f"/api/v1/scores/{score.id}/notes",
                json={
                    "expected_revision": 4,
                    "measure_number": 1,
                    "part_id": "P1",
                    "pitch": "E",
                    "octave": 4,
                    "quarter_length": 1,
                },
            )
            assert unauthorized.status_code == 401
    finally:
        app.dependency_overrides.clear()
        await engine.dispose()


@pytest.mark.asyncio
async def test_add_note_respects_position_voice_and_measure_capacity():
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    try:
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=7,
                project_id=uuid.uuid4(),
                recognition_result_id=uuid.uuid4(),
                musicxml=MUSICXML,
                title="Positioned note",
            )
            service = ScoreService(db)
            revision, new_id = await service.add_note(
                score,
                expected_revision=1,
                measure_number=1,
                part_id="Piano",
                pitch_name="D",
                quarter_length=0.5,
                position=2,
                octave=5,
                accidental="flat",
                voice_id="1",
            )
            assert revision == 2
            assert new_id
            updated = MusicXMLService.parse(score.draft_musicxml_content)
            inserted = next(
                element for element in updated.recurse().notes
                if element.pitch.nameWithOctave == "D-5"
            )
            assert inserted.getOffsetInHierarchy(
                inserted.getContextByClass(stream.Measure)
            ) == 2

            with pytest.raises(HTTPException, match="overlaps another element"):
                await service.add_note(
                    score, 2, 1, "Piano", "E4", 0.5, position=0, voice_id="1"
                )
            with pytest.raises(HTTPException, match="exceed measure duration"):
                await service.add_note(
                    score, 2, 1, "Piano", "E4", 0.5, position=3.75, voice_id="1"
                )
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_add_notes_to_an_empty_measure_and_append_consecutively():
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    try:
        source = MusicXMLService.parse(MUSICXML)
        source.parts[0].append(stream.Measure(number=2))
        musicxml = MusicXMLService.serialize(source)
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=None,
                project_id=None,
                recognition_result_id=uuid.uuid4(),
                musicxml=musicxml,
                title="Empty measure additions",
                guest_session_id="guest-empty-measure",
            )
            service = ScoreService(db)
            first_revision, first_id = await service.add_note(
                score,
                expected_revision=1,
                measure_number=2,
                part_id="Piano",
                pitch_name="F",
                octave=5,
                accidental="sharp",
                quarter_length=0.5,
            )
            second_revision, second_id = await service.add_note(
                score,
                expected_revision=first_revision,
                measure_number=2,
                part_id="Piano",
                pitch_name="G",
                octave=4,
                quarter_length=1,
                position=0.5,
                voice_id="1",
            )

            assert (first_revision, second_revision) == (2, 3)
            assert first_id != second_id
            updated = MusicXMLService.parse(
                score.draft_musicxml_content,
                require_notes=False,
            )
            measure = updated.parts[0].measure(2)
            added = list(measure.notes)
            assert [
                (element.pitch.nameWithOctave, element.duration.quarterLength)
                for element in added
            ] == [("F#5", 0.5), ("G4", 1.0)]
            assert [element.getOffsetInHierarchy(updated.parts[0].measure(2)) for element in added] == [
                0.0,
                0.5,
            ]
            notation = MusicXMLService.build_notation(
                updated,
                score.id,
                second_revision,
            )
            note_elements = notation["parts"][0]["measures"][1]["elements"]
            assert [element["id"] for element in note_elements if element["kind"] == "note"] == [
                first_id,
                second_id,
            ]
            remaining_rests = list(measure.getElementsByClass(note.Rest))
            assert [
                (rest.offset, rest.duration.quarterLength)
                for rest in remaining_rests
            ] == [(1.5, 2.0), (3.5, 0.5)]
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_deleting_the_last_note_keeps_a_valid_editable_musicxml_draft():
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    try:
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=None,
                project_id=None,
                recognition_result_id=uuid.uuid4(),
                musicxml=MUSICXML,
                title="Empty score after deletion",
                guest_session_id="guest-delete-all",
            )
            service = ScoreService(db)
            initial = MusicXMLService.build_notation(
                service.get_draft(score),
                score.id,
                score.draft_revision,
            )["parts"][0]["measures"][0]["elements"]
            note_id = next(item["id"] for item in initial if item["kind"] == "note")
            assert await service.delete_note_or_rest(score, note_id, 1) == 2

            draft = service.get_draft(score)
            notation = MusicXMLService.build_notation(
                draft,
                score.id,
                score.draft_revision,
            )
            elements = notation["parts"][0]["measures"][0]["elements"]
            assert elements
            assert all(item["kind"] == "rest" for item in elements)
            assert MusicXMLService.validate(
                score.draft_musicxml_content,
                require_notes=False,
            )
            with pytest.raises(MusicXMLValidationError, match="no recognized notes"):
                MusicXMLService.parse(score.draft_musicxml_content)
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_sequential_edits_after_add_keep_ids_revisions_and_musicxml_in_sync():
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    try:
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=7,
                project_id=uuid.uuid4(),
                recognition_result_id=uuid.uuid4(),
                musicxml=MUSICXML,
                title="Sequential note edits",
            )
            service = ScoreService(db)
            original_id = MusicXMLService.build_notation(
                service.get_draft(score), score.id, 1
            )["parts"][0]["measures"][0]["elements"][0]["id"]

            assert await service.update_note(
                score, original_id, 1, "D", 5, "flat", None, True
            ) == 2
            revision, added_id = await service.add_note(
                score,
                2,
                1,
                "Piano",
                "G",
                1,
                position=2,
                octave=4,
                voice_id="1",
            )
            assert revision == 3
            assert await service.update_note(
                score, added_id, 3, "A", 5, "sharp", 0.5, True
            ) == 4
            assert await service.update_note(
                score, original_id, 4, "E", 4, "natural", None, True
            ) == 5

            notation = MusicXMLService.build_notation(
                service.get_draft(score), score.id, score.draft_revision
            )
            elements = notation["parts"][0]["measures"][0]["elements"]
            by_id = {element["id"]: element for element in elements}
            assert set((original_id, added_id)).issubset(by_id)
            assert by_id[original_id]["pitch"] == "E"
            assert by_id[original_id]["octave"] == 4
            assert by_id[added_id]["pitch"] == "A#"
            assert by_id[added_id]["octave"] == 5
            assert by_id[added_id]["duration"] == 0.5

            persisted = MusicXMLService.parse(score.draft_musicxml_content)
            pitches = {
                element.pitch.nameWithOctave
                for element in persisted.recurse().getElementsByClass(note.Note)
            }
            assert {"E4", "A#5"}.issubset(pitches)
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_update_and_delete_single_chord_tone_preserves_other_pitches():
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    try:
        score_stream = stream.Score()
        part = stream.Part(id="P1")
        measure = stream.Measure(number=1)
        measure.insert(0, meter.TimeSignature("4/4"))
        measure.insert(0, chord.Chord(["C4", "E4", "G4"]))
        part.append(measure)
        score_stream.insert(0, part)
        musicxml = MusicXMLService.serialize(score_stream)

        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=7,
                project_id=uuid.uuid4(),
                recognition_result_id=uuid.uuid4(),
                musicxml=musicxml,
                title="Chord edit",
            )
            service = ScoreService(db)
            notation = MusicXMLService.build_notation(
                service.get_draft(score), score.id, 1
            )
            chord_element = notation["parts"][0]["measures"][0]["elements"][0]
            assert len(chord_element["tone_ids"]) == 3
            original_tone_ids = list(chord_element["tone_ids"])

            await service.update_note(
                score,
                chord_element["tone_ids"][1],
                expected_revision=1,
                pitch_name="F",
                octave=5,
                accidental="sharp",
                quarter_length=None,
                accidental_provided=True,
            )
            updated = MusicXMLService.parse(score.draft_musicxml_content)
            updated_chord = next(updated.recurse().getElementsByClass(chord.Chord))
            assert {pitch.nameWithOctave for pitch in updated_chord.pitches} == {
                "C4", "F#5", "G4"
            }

            updated_notation = MusicXMLService.build_notation(
                updated, score.id, score.draft_revision
            )
            updated_chord_element = updated_notation["parts"][0]["measures"][0]["elements"][0]
            assert updated_chord_element["tone_ids"] == original_tone_ids
            await service.delete_note_or_rest(
                score,
                updated_chord_element["tone_ids"][0],
                expected_revision=score.draft_revision,
            )
            result = MusicXMLService.parse(score.draft_musicxml_content)
            remaining_chord = next(result.recurse().getElementsByClass(chord.Chord))
            assert {pitch.nameWithOctave for pitch in remaining_chord.pitches} == {
                "F#5", "G4"
            }
            remaining_notation = MusicXMLService.build_notation(
                result, score.id, score.draft_revision
            )
            remaining_chord_element = remaining_notation["parts"][0]["measures"][0]["elements"][0]
            assert remaining_chord_element["tone_ids"] == original_tone_ids[1:]
            await service.update_note(
                score,
                remaining_chord_element["tone_ids"][0],
                expected_revision=score.draft_revision,
                pitch_name="A",
                octave=4,
                accidental=None,
                quarter_length=None,
            )
            latest = MusicXMLService.parse(score.draft_musicxml_content)
            final_chord = next(latest.recurse().getElementsByClass(chord.Chord))
            assert {pitch.nameWithOctave for pitch in final_chord.pitches} == {
                "A4", "G4"
            }
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_pdf_export_uses_latest_draft_and_downloads_completed_job(monkeypatch, tmp_path):
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    guest_session_id = "guest-export-test"
    exported_xml = {}
    pdf_path = tmp_path / "draft.pdf"
    pdf_path.write_bytes(b"%PDF-1.4 test")

    def fake_export_pdf(musicxml, job_id):
        exported_xml["content"] = musicxml
        return pdf_path

    monkeypatch.setattr(ExportService, "export_pdf", fake_export_pdf)

    async def override_db():
        async with session_factory() as session:
            yield session

    async def override_principal():
        return {"kind": "guest", "guest_session_id": guest_session_id}

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_principal] = override_principal
    try:
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=None,
                project_id=None,
                recognition_result_id=uuid.uuid4(),
                musicxml=MUSICXML,
                title="Guest score",
                guest_session_id=guest_session_id,
            )
            note_id = MusicXMLService.build_notation(
                ScoreService(db).get_draft(score), score.id, 1
            )["parts"][0]["measures"][0]["elements"][0]["id"]
            await ScoreService(db).update_note(
                score,
                note_id,
                expected_revision=1,
                pitch_name="D",
                octave=5,
                accidental=None,
                quarter_length=None,
            )

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            response = await client.post(
                f"/api/v1/scores/{score.id}/exports",
                json={"format": "pdf"},
            )
            assert response.status_code == 200, response.text
            job = response.json()
            assert job["status"] == "completed"
            assert job["version_id"] is None
            exported = MusicXMLService.parse(exported_xml["content"])
            exported_note = next(exported.recurse().getElementsByClass(note.Note))
            assert exported_note.pitch.nameWithOctave == "D5"

            status_response = await client.get(f"/api/v1/exports/{job['id']}")
            assert status_response.status_code == 200
            download_response = await client.get(
                f"/api/v1/exports/{job['id']}/download"
            )
            assert download_response.status_code == 200
            assert download_response.content.startswith(b"%PDF-")
    finally:
        app.dependency_overrides.clear()
        await engine.dispose()


@pytest.mark.asyncio
async def test_score_rename_delete_and_export_cleanup_preserve_ownership(tmp_path):
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async def override_db():
        async with session_factory() as session:
            yield session

    async def override_principal():
        return {"kind": "user", "user_id": 42, "token": "test"}

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_principal] = override_principal
    try:
        async with session_factory() as db:
            score = await ScoreService(db).create_score(
                user_id=42,
                project_id=None,
                recognition_result_id=uuid.uuid4(),
                musicxml=MUSICXML,
                title="Original name",
            )
            export_file = tmp_path / "export.musicxml"
            export_file.write_text(MUSICXML, encoding="utf-8")
            db.add(ExportJob(
                score_id=score.id,
                version_id=score.current_version_id,
                user_id=42,
                format="musicxml",
                status="completed",
                storage_path=str(export_file),
            ))
            await db.commit()

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            renamed = await client.patch(
                f"/api/v1/scores/{score.id}",
                json={"title": "  Renamed score  "},
            )
            assert renamed.status_code == 200, renamed.text
            assert renamed.json()["title"] == "Renamed score"

            empty = await client.patch(
                f"/api/v1/scores/{score.id}",
                json={"title": "   "},
            )
            assert empty.status_code == 422

            deleted = await client.delete(f"/api/v1/scores/{score.id}")
            assert deleted.status_code == 204

        assert not export_file.exists()

        async with session_factory() as db:
            assert await db.get(Score, score.id) is None
            export_count = await db.execute(
                ExportJob.__table__.select().where(ExportJob.score_id == score.id)
            )
            assert export_count.first() is None

            other_score = await ScoreService(db).create_score(
                user_id=99,
                project_id=None,
                recognition_result_id=uuid.uuid4(),
                musicxml=MUSICXML,
                title="Other user's score",
            )

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            unauthorized = await client.patch(
                f"/api/v1/scores/{other_score.id}",
                json={"title": "Should fail"},
            )
            assert unauthorized.status_code == 403
    finally:
        app.dependency_overrides.clear()
        await engine.dispose()


def test_reject_unsafe_xml():
    unsafe = """<?xml version="1.0"?>
<!DOCTYPE score-partwise [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<score-partwise>&xxe;</score-partwise>"""
    with pytest.raises(MusicXMLValidationError):
        MusicXMLService.parse(unsafe)
