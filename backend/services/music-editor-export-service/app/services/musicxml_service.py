import tempfile
from pathlib import Path
from io import BytesIO

from fastapi import HTTPException, status
from defusedxml import ElementTree
from music21 import converter, stream, pitch, chord, tempo, key, meter, clef, instrument
from music21.note import Rest, Note
from music21.metadata import Metadata
from app.core.config import settings


class MusicXMLValidationError(ValueError):
    pass


class MusicXMLService:
    @staticmethod
    def parse(musicxml: str):
        if not musicxml or "<score-partwise" not in musicxml:
            raise MusicXMLValidationError("Content is not a partwise MusicXML document")
        encoded = musicxml.encode("utf-8")
        if len(encoded) > settings.MAX_MUSICXML_BYTES:
            raise MusicXMLValidationError("MusicXML content exceeds the maximum allowed size")
        try:
            ElementTree.parse(BytesIO(encoded))
        except Exception as exc:
            raise MusicXMLValidationError(f"Unsafe or invalid XML: {exc}") from exc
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
            chord_index = 0
            for measure in part.getElementsByClass(stream.Measure):
                measure_number = measure.number if measure.number is not None else measure_index(measure, part)
                for element in measure.recurse().notesAndRests:
                    if isinstance(element, Rest):
                        kind = "rest"
                    elif isinstance(element, chord.Chord):
                        kind = "chord"
                    else:
                        kind = "note"
                    if not isinstance(element.id, str) or not element.id:
                        number = {"rest": rest_index, "note": note_index, "chord": chord_index}[kind]
                        element.id = f"{part_id}-m{measure_number}-{kind}-{number + 1}"
                    if kind == "rest":
                        rest_index += 1
                    elif kind == "chord":
                        chord_index += 1
                    else:
                        note_index += 1

    @staticmethod
    def get_metadata(score):
        metadata: Metadata | None = score.metadata
        title = None
        composer = None
        if metadata is not None:
            title = metadata.title
            composer = metadata.composer

        tempo_mark = score.recurse().getElementsByClass(tempo.TempoIndication).first()
        tempo_value = None
        if tempo_mark is not None:
            tempo_value = getattr(tempo_mark, "number", None)

        key_signature = score.recurse().getElementsByClass(key.KeySignature).first()
        time_signature = score.recurse().getElementsByClass(meter.TimeSignature).first()
        return {
            "title": str(title) if title else "Untitled score",
            "composer": str(composer) if composer else None,
            "tempo": float(tempo_value) if tempo_value is not None else None,
            "key_signature": key_signature.shorthand if key_signature is not None else None,
            "time_signature": time_signature.ratioString if time_signature is not None else None,
        }

    @staticmethod
    def build_notation(score, score_id, draft_revision) -> dict:
        MusicXMLService.assign_stable_ids(score)
        metadata = MusicXMLService.get_metadata(score)
        parts = []
        for part_index, part in enumerate(score.parts):
            part_id = str(part.id or f"part-{part_index + 1}")
            part_name = part.partName or part_id
            instrument_obj = part.recurse().getElementsByClass(instrument.Instrument).first()
            instrument_name = None
            if instrument_obj is not None:
                instrument_name = instrument_obj.instrumentName or instrument_obj.bestName()
            staff_numbers = sorted({
                int(element.staffNumber)
                for element in part.recurse().notesAndRests
                if getattr(element, "staffNumber", None) is not None
            })
            measures = []
            for measure in part.getElementsByClass(stream.Measure):
                measure_number = measure.number if measure.number is not None else measure_index(measure, part)
                clef_obj = measure.recurse().getElementsByClass(clef.Clef).first()
                key_obj = measure.recurse().getElementsByClass(key.KeySignature).first()
                time_obj = measure.recurse().getElementsByClass(meter.TimeSignature).first()
                elements = []
                for element in measure.recurse().notesAndRests:
                    element_id = str(element.id)
                    if isinstance(element, Rest):
                        kind = "rest"
                        pitch_name = None
                        octave = None
                        accidental = None
                    elif isinstance(element, chord.Chord):
                        kind = "chord"
                        pitch_name = ".".join(p.nameWithOctave for p in element.pitches)
                        octave = element.pitches[-1].octave
                        accidental = element.pitches[-1].accidental.name if element.pitches[-1].accidental else None
                    else:
                        kind = "note"
                        pitch_name = element.pitch.name
                        octave = element.pitch.octave
                        accidental = element.pitch.accidental.name if element.pitch.accidental else None
                    dotted = bool(getattr(element.duration, "dots", 0))
                    elements.append({
                        "id": element_id,
                        "kind": kind,
                        "pitch": pitch_name,
                        "octave": octave,
                        "accidental": accidental,
                        "duration": float(element.duration.quarterLength),
                        "type": element.duration.type,
                        "dotted": dotted,
                        "measure_number": measure_number,
                        "part_id": part_id,
                        "voice_id": str(element.getContextByClass(stream.Voice).id)
                        if element.getContextByClass(stream.Voice) is not None
                        else None,
                    })
                measures.append({
                    "number": measure_number,
                    "clef": clef_obj.sign if clef_obj is not None else None,
                    "key_signature": key_obj.shorthand if key_obj is not None else None,
                    "time_signature": time_obj.ratioString if time_obj is not None else None,
                    "elements": elements,
                })
            parts.append({
                "id": part_id,
                "name": str(part_name),
                "instrument": str(instrument_name) if instrument_name else None,
                "staves": staff_numbers,
                "measures": measures,
            })
        return {
            "score_id": score_id,
            "title": metadata["title"],
            "composer": metadata["composer"],
            "tempo": metadata["tempo"],
            "key_signature": metadata["key_signature"],
            "time_signature": metadata["time_signature"],
            "revision": draft_revision,
            "parts": parts,
        }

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
