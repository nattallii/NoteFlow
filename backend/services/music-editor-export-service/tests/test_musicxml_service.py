from music21 import note

from app.services.musicxml_service import MusicXMLService
from app.services.export_service import ExportService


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
    import uuid
    path = ExportService.export_midi(MUSICXML, uuid.uuid4())
    assert path.is_file()
    assert path.stat().st_size > 0
