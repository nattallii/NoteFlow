import uuid

from music21 import key, note
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.models.score import Score, ScoreVersion
from app.services.export_service import ExportService
from app.services.musicxml_service import MusicXMLService, MusicXMLValidationError
from app.services.score_service import ScoreService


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
async def test_import_persists_recognized_musicxml_and_initial_score_version():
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
            project_id = uuid.uuid4()
            result_id = uuid.uuid4()
            score = await ScoreService(db).create_score(
                user_id=7,
                project_id=project_id,
                recognition_result_id=result_id,
                musicxml=MUSICXML,
                title="Recognized score",
            )
            stored = await db.get(Score, score.id)
            version = await db.get(ScoreVersion, score.current_version_id)
            parsed = MusicXMLService.parse(stored.draft_musicxml_content)

            assert stored.project_id == project_id
            assert stored.recognition_result_id == result_id
            assert stored.draft_revision == 1
            assert stored.draft_musicxml_content == MUSICXML
            assert version.version_number == 1
            assert version.musicxml_content == MUSICXML
            assert [element.pitch.nameWithOctave for element in parsed.recurse().notes] == ["C4"]
            notation = MusicXMLService.build_notation(parsed, stored.id, stored.draft_revision)
            assert notation["parts"][0]["measures"][0]["elements"][0]["id"]
    finally:
        await engine.dispose()


def test_reject_unsafe_xml():
    unsafe = """<?xml version="1.0"?>
<!DOCTYPE score-partwise [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<score-partwise>&xxe;</score-partwise>"""
    with pytest.raises(MusicXMLValidationError):
        MusicXMLService.parse(unsafe)
