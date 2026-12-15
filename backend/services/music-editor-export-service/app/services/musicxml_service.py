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
    def key_signature_name(key_obj) -> str | None:
        if isinstance(key_obj, key.Key):
            key_obj = key.KeySignature(key_obj.sharps)
        if isinstance(key_obj, key.KeySignature):
            return key_obj.asKey().tonic.name.replace("-", "b")
        return None

    @staticmethod
    def parse(musicxml: str):
        if not musicxml or "<score-partwise" not in musicxml:
            raise MusicXMLValidationError("Content is not a partwise MusicXML document")
        encoded = musicxml.encode("utf-8")
        if len(encoded) > settings.MAX_MUSICXML_BYTES:
            raise MusicXMLValidationError("MusicXML content exceeds the maximum allowed size")
        try:
            root = ElementTree.parse(BytesIO(encoded)).getroot()
        except Exception as exc:
            raise MusicXMLValidationError(f"Unsafe or invalid XML: {exc}") from exc
        root_name = root.tag.rsplit("}", 1)[-1]
        if root_name not in {"score-partwise", "score-timewise"}:
            raise MusicXMLValidationError("Content is not a valid MusicXML score")
        try:
            score = converter.parseData(musicxml)
        except Exception as exc:
            raise MusicXMLValidationError(f"Unable to parse MusicXML: {exc}") from exc
        if not isinstance(score, stream.Score) or not score.parts:
            raise MusicXMLValidationError("MusicXML must contain at least one score part")
        notes_and_rests = list(score.recurse().notesAndRests)
        if not any(isinstance(element, (Note, chord.Chord)) for element in notes_and_rests):
            raise MusicXMLValidationError("MusicXML contains no recognized notes or chords")
        if not any(
            part.getElementsByClass(stream.Measure)
            for part in score.parts
        ):
            raise MusicXMLValidationError("MusicXML contains no measures")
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
            used_ids: set[str] = set()
            for measure in part.getElementsByClass(stream.Measure):
                measure_number = measure.number if measure.number is not None else measure_index(measure, part)
                for element in measure.recurse().notesAndRests:
                    if isinstance(element, Rest):
                        kind = "rest"
                    elif isinstance(element, chord.Chord):
                        kind = "chord"
                    else:
                        kind = "note"
                    current_id = element.id if isinstance(element.id, str) else ""
                    if not current_id or current_id in used_ids:
                        number = {"rest": rest_index, "note": note_index, "chord": chord_index}[kind]
                        element.id = f"{part_id}-m{measure_number}-{kind}-{number + 1}"
                    else:
                        element.id = current_id
                    used_ids.add(str(element.id))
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
            "key_signature": MusicXMLService.key_signature_name(key_signature),
            "time_signature": time_signature.ratioString if time_signature is not None else None,
        }

    @staticmethod
    def build_notation(score, score_id, draft_revision) -> dict:
        MusicXMLService.assign_stable_ids(score)
        metadata = MusicXMLService.get_metadata(score)
        parts = []
        note_count = 0
        rest_count = 0
        chord_count = 0
        voice_ids: set[str] = set()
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
            active_clef = None
            active_key = None
            active_time = None
            for measure in part.getElementsByClass(stream.Measure):
                measure_number = measure.number if measure.number is not None else measure_index(measure, part)
                clef_obj = measure.recurse().getElementsByClass(clef.Clef).first()
                key_obj = measure.recurse().getElementsByClass(key.KeySignature).first()
                time_obj = measure.recurse().getElementsByClass(meter.TimeSignature).first()
                if clef_obj is not None:
                    active_clef = clef_obj
                if key_obj is not None:
                    active_key = key_obj
                if time_obj is not None:
                    active_time = time_obj
                elements = []
                for element in measure.recurse().notesAndRests:
                    element_id = str(element.id)
                    if isinstance(element, Rest):
                        kind = "rest"
                        rest_count += 1
                        pitch_name = None
                        octave = None
                        accidental = None
                        pitch_accidentals = []
                    elif isinstance(element, chord.Chord):
                        kind = "chord"
                        chord_count += 1
                        pitch_name = ".".join(p.nameWithOctave for p in element.pitches)
                        octave = element.pitches[-1].octave
                        accidental = element.pitches[-1].accidental.name if element.pitches[-1].accidental else None
                        pitch_accidentals = [
                            p.accidental.name if p.accidental else None
                            for p in element.pitches
                        ]
                    else:
                        kind = "note"
                        note_count += 1
                        pitch_name = element.pitch.name
                        octave = element.pitch.octave
                        accidental = element.pitch.accidental.name if element.pitch.accidental else None
                        pitch_accidentals = [
                            element.pitch.accidental.name if element.pitch.accidental else None
                        ]
                    dotted = bool(getattr(element.duration, "dots", 0))
                    voice = element.getContextByClass(stream.Voice)
                    voice_id = str(voice.id) if voice is not None and voice.id is not None else "1"
                    voice_ids.add(voice_id)
                    elements.append({
                        "id": element_id,
                        "kind": kind,
                        "pitch": pitch_name,
                        "octave": octave,
                        "accidental": accidental,
                        "pitch_accidentals": pitch_accidentals,
                        "duration": float(element.duration.quarterLength),
                        "type": element.duration.type,
                        "dotted": dotted,
                        "offset": float(element.getOffsetInHierarchy(measure)),
                        "measure_number": measure_number,
                        "part_id": part_id,
                        "staff": int(getattr(element, "staffNumber", 1) or 1),
                        "voice_id": voice_id,
                    })
                measures.append({
                    "number": measure_number,
                    "clef": active_clef.sign if active_clef is not None else None,
                    "key_signature": MusicXMLService.key_signature_name(active_key),
                    "time_signature": active_time.ratioString if active_time is not None else None,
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
            "diagnostics": {
                "part_count": len(parts),
                "measure_count": sum(len(part["measures"]) for part in parts),
                "staff_count": sum(len(part["staves"]) or 1 for part in parts),
                "voice_count": len(voice_ids),
                "note_count": note_count,
                "rest_count": rest_count,
                "chord_count": chord_count,
            },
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
