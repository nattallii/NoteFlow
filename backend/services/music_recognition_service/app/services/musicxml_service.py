from copy import deepcopy
import math
from pathlib import Path
from xml.etree import ElementTree
import zipfile

from music21 import converter
from music21 import stream
from music21.chord import Chord
from music21.note import Note, Rest


class MusicXMLValidationError(Exception):
    pass


def validate_musicxml(path: Path) -> dict[str, int]:
    if not path.is_file() or path.stat().st_size == 0:
        raise MusicXMLValidationError("OMR did not produce a MusicXML file")
    try:
        root = ElementTree.parse(path).getroot()
        root_name = root.tag.rsplit("}", 1)[-1]
        if root_name not in {"score-partwise", "score-timewise"}:
            raise MusicXMLValidationError("Output is not a valid MusicXML root")

        score = converter.parse(str(path), format="musicxml")
        if len(score.parts) == 0:
            raise MusicXMLValidationError("MusicXML contains no score parts")
        measures = sum(
            len(part.getElementsByClass(stream.Measure))
            for part in score.parts
        )
        elements = list(score.recurse().notesAndRests)
        note_count = sum(isinstance(element, Note) for element in elements)
        chord_count = sum(isinstance(element, Chord) for element in elements)
        rest_count = sum(isinstance(element, Rest) for element in elements)
        voice_count = len({
            str(voice.id)
            for voice in score.recurse().getElementsByClass(stream.Voice)
            if getattr(voice, "id", None) is not None
        })
        staff_count = len({
            int(element.staffNumber)
            for element in score.recurse().notesAndRests
            if getattr(element, "staffNumber", None) is not None
        })
        if measures == 0:
            raise MusicXMLValidationError("MusicXML contains no measures")
        if note_count + chord_count == 0:
            raise MusicXMLValidationError("MusicXML contains no recognized notes or chords")
        measure_objects = [
            measure
            for part in score.parts
            for measure in part.getElementsByClass(stream.Measure)
        ]
        empty_measure_count = sum(
            not list(measure.recurse().notesAndRests)
            for measure in measure_objects
        )
        pitches = [
            element.pitch
            for element in elements
            if isinstance(element, Note)
        ] + [
            pitch_obj
            for element in elements
            if isinstance(element, Chord)
            for pitch_obj in element.pitches
        ]
        invalid_pitch_count = sum(
            pitch_obj.octave is None or pitch_obj.step not in "ABCDEFG"
            for pitch_obj in pitches
        )
        invalid_duration_count = sum(
    not getattr(element.duration, "isGrace", False)
    and (
        not math.isfinite(float(element.duration.quarterLength))
        or float(element.duration.quarterLength) <= 0
    )
    for element in elements
)
        if invalid_pitch_count:
            raise MusicXMLValidationError("MusicXML contains notes with an invalid pitch or octave")
        if invalid_duration_count:
            raise MusicXMLValidationError("MusicXML contains notes or rests with an invalid duration")
        return {
            "part_count": len(score.parts),
            "measure_count": measures,
            "note_count": note_count,
            "chord_count": chord_count,
            "rest_count": rest_count,
            "voice_count": voice_count or 1,
            "staff_count": staff_count or 1,
            "empty_measure_count": empty_measure_count,
            "invalid_pitch_count": invalid_pitch_count,
            "invalid_duration_count": invalid_duration_count,
        }
    except MusicXMLValidationError:
        raise
    except Exception as exc:
        raise MusicXMLValidationError("Generated MusicXML could not be validated") from exc


def merge_musicxml(parts: list[Path], output: Path) -> None:
    normalized: list[Path] = []
    for index, part in enumerate(parts):
        if zipfile.is_zipfile(part):
            with zipfile.ZipFile(part) as archive:
                members = archive.namelist()
                musicxml_member = None
                if "META-INF/container.xml" in members:
                    container = ElementTree.fromstring(
                        archive.read("META-INF/container.xml")
                    )
                    rootfile = next(
                        (
                            element
                            for element in container.iter()
                            if element.tag.rsplit("}", 1)[-1] == "rootfile"
                        ),
                        None,
                    )
                    if rootfile is not None:
                        candidate = rootfile.attrib.get("full-path")
                        if candidate in members:
                            musicxml_member = candidate
                if musicxml_member is None:
                    xml_members = [
                        name for name in members
                        if name.lower().endswith((".xml", ".musicxml"))
                        and "container.xml" not in name.lower()
                    ]
                    if len(xml_members) == 1:
                        musicxml_member = xml_members[0]
                if musicxml_member is None:
                    raise MusicXMLValidationError("Compressed MXL file contains no MusicXML document")
                xml_data = archive.read(musicxml_member)
            normalized_path = output.parent / f"normalized-{index:04d}.musicxml"
            normalized_path.write_bytes(xml_data)
            normalized.append(normalized_path)
        else:
            normalized.append(part)

    page_scores = [
        converter.parse(str(path), format="musicxml")
        for path in normalized
    ]
    if len(page_scores) == 1:
        output.write_bytes(normalized[0].read_bytes())
        validate_musicxml(output)
        return

    combined = stream.Score()
    combined.metadata = page_scores[0].metadata
    expected_part_count = len(page_scores[0].parts)
    if any(len(page_score.parts) != expected_part_count for page_score in page_scores):
        raise MusicXMLValidationError("OMR produced inconsistent parts across pages")

    for part_index, first_page_part in enumerate(page_scores[0].parts):
        combined_part = deepcopy(first_page_part)
        for measure in list(combined_part.getElementsByClass(stream.Measure)):
            combined_part.remove(measure)

        measure_number = 1
        for page_score in page_scores:
            page_part = page_score.parts[part_index]
            for measure in page_part.getElementsByClass(stream.Measure):
                merged_measure = deepcopy(measure)
                merged_measure.number = measure_number
                combined_part.append(merged_measure)
                measure_number += 1

        combined.insert(0, combined_part)

    combined.write("musicxml", fp=str(output))
    validate_musicxml(output)
