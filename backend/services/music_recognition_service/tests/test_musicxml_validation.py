import zipfile

import pytest

from app.services.musicxml_service import (
    MusicXMLValidationError,
    merge_musicxml,
    validate_musicxml,
)


MUSICXML = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
      </note>
      <note><rest/><duration>1</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>
"""

EMPTY_MUSICXML = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1" /></part>
</score-partwise>
"""


def test_validate_musicxml_counts_actual_notation(tmp_path):
    source = tmp_path / "score.musicxml"
    source.write_text(MUSICXML, encoding="utf-8")

    assert validate_musicxml(source) == {
        "part_count": 1,
        "measure_count": 1,
        "note_count": 1,
        "chord_count": 0,
        "rest_count": 1,
        "voice_count": 1,
        "staff_count": 1,
        "empty_measure_count": 0,
        "invalid_pitch_count": 0,
        "invalid_duration_count": 0,
    }


def test_reject_musicxml_with_parts_but_no_recognized_notes(tmp_path):
    source = tmp_path / "empty.musicxml"
    source.write_text(EMPTY_MUSICXML, encoding="utf-8")

    with pytest.raises(MusicXMLValidationError, match="no recognized notes or chords"):
        validate_musicxml(source)


def test_merge_musicxml_pages_into_one_part_with_contiguous_measures(tmp_path):
    first_page = tmp_path / "page-1.musicxml"
    second_page = tmp_path / "page-2.musicxml"
    output = tmp_path / "merged.musicxml"
    first_page.write_text(MUSICXML, encoding="utf-8")
    second_page.write_text(MUSICXML, encoding="utf-8")

    merge_musicxml([first_page, second_page], output)
    parsed = validate_musicxml(output)

    assert parsed["part_count"] == 1
    assert parsed["measure_count"] == 2
    assert parsed["note_count"] == 2
    assert parsed["rest_count"] == 2


def test_read_mxl_musicxml_from_container_rootfile(tmp_path):
    compressed = tmp_path / "score.mxl"
    output = tmp_path / "unpacked.musicxml"
    with zipfile.ZipFile(compressed, "w") as archive:
        archive.writestr(
            "META-INF/container.xml",
            '<container><rootfiles><rootfile full-path="scores/score.musicxml" '
            'media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>',
        )
        archive.writestr("metadata.xml", "<metadata />")
        archive.writestr("scores/score.musicxml", MUSICXML)

    merge_musicxml([compressed], output)

    assert validate_musicxml(output)["note_count"] == 1
