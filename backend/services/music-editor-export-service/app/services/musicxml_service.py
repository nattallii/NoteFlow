import tempfile
from pathlib import Path

from fastapi import HTTPException, status
from music21 import converter, stream, pitch
from music21.note import Rest


class MusicXMLValidationError(ValueError):
    pass


class MusicXMLService:
    @staticmethod
    def parse(musicxml: str):
        if not musicxml or "<score-partwise" not in musicxml:
            raise MusicXMLValidationError("Content is not a partwise MusicXML document")
        try:
            score = converter.parseData(musicxml)
        except Exception as exc:
            raise MusicXMLValidationError(f"Unable to parse MusicXML: {exc}") from exc
        if not isinstance(score, stream.Score) or not score.parts:
            raise MusicXMLValidationError("MusicXML must contain at least one score part")
        return score

    @staticmethod
    def serialize(score) -> str:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "score.musicxml"
            score.write("musicxml", fp=str(path))
            musicxml = path.read_text(encoding="utf-8")
        if "<score-partwise" not in musicxml:
            raise MusicXMLValidationError("Serialized result is not valid MusicXML")
        return musicxml

    @staticmethod
    def validate(musicxml: str) -> str:
        score = MusicXMLService.parse(musicxml)
        serialized = MusicXMLService.serialize(score)
        MusicXMLService.parse(serialized)
        return serialized

    @staticmethod
    def assign_stable_ids(score) -> None:
        for part_index, part in enumerate(score.parts):
            part_id = part.id if isinstance(part.id, str) and part.id else f"part-{part_index + 1}"
            part.id = part_id
            note_index = 0
            rest_index = 0
            for measure in part.getElementsByClass(stream.Measure):
                measure_number = measure.number if measure.number is not None else measure_index(measure, part)
                for element in measure.recurse().notesAndRests:
                    kind = "rest" if isinstance(element, Rest) else "note"
                    if not isinstance(element.id, str) or not element.id:
                        number = rest_index if kind == "rest" else note_index
                        element.id = f"{part_id}-m{measure_number}-{kind}-{number + 1}"
                    if kind == "rest":
                        rest_index += 1
                    else:
                        note_index += 1

    @staticmethod
    def find_element(score, element_id: str):
        for element in score.recurse().notesAndRests:
            if getattr(element, "id", None) == element_id:
                return element
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Musical element not found")

    @staticmethod
    def find_part(score, part_id: str | None):
        if part_id:
            for part in score.parts:
                if str(part.id) == part_id:
                    return part
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Part not found")
        return score.parts[0]

    @staticmethod
    def find_measure(part, measure_number: int):
        measures = list(part.getElementsByClass(stream.Measure))
        for measure in measures:
            if measure.number == measure_number:
                return measure
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Measure not found")

    @staticmethod
    def validate_pitch(value: str) -> pitch.Pitch:
        try:
            parsed = pitch.Pitch(value)
        except Exception as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Invalid pitch: {value}") from exc
        if parsed.octave is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Pitch must include an octave")
        return parsed


def measure_index(measure, part) -> int:
    measures = list(part.getElementsByClass(stream.Measure))
    try:
        return measures.index(measure) + 1
    except ValueError:
        return 1
