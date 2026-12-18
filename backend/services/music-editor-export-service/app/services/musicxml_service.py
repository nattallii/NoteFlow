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
            sharps = key_obj.sharps
        elif isinstance(key_obj, key.KeySignature):
            sharps = key_obj.sharps
        else:
            return None
        names = {
            -7: "Cb", -6: "Gb", -5: "Db", -4: "Ab", -3: "Eb",
            -2: "Bb", -1: "F", 0: "C", 1: "G", 2: "D",
            3: "A", 4: "E", 5: "B", 6: "F#", 7: "C#",
        }
        return names.get(sharps)
        return None

    @staticmethod
    def parse(musicxml: str, require_notes: bool = True):
        if not musicxml or not any(
            root_name in musicxml for root_name in ("<score-partwise", "<score-timewise")
        ):
            raise MusicXMLValidationError("Content is not a MusicXML score document")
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
        MusicXMLService._restore_element_ids(score, root)
        notes_and_rests = list(score.recurse().notesAndRests)
        if require_notes and not any(
            isinstance(element, (Note, chord.Chord)) for element in notes_and_rests
        ):
            raise MusicXMLValidationError("MusicXML contains no recognized notes or chords")
        if not any(
            part.getElementsByClass(stream.Measure)
            for part in score.parts
        ):
            raise MusicXMLValidationError("MusicXML contains no measures")
        return score

    @staticmethod
    def _restore_element_ids(score, root) -> None:
        for event, candidate, tone_index, _ in MusicXMLService._musicxml_element_matches(score, root):
            element_id = event.attrib.get("id")
            if candidate is None or not element_id:
                continue
            source_id = getattr(candidate, "_noteflow_source_id", None)
            if not source_id:
                candidate._noteflow_source_id = element_id
            if isinstance(candidate, chord.Chord) and tone_index is not None:
                tone_ids = list(
                    getattr(candidate, "_noteflow_tone_ids", [None] * len(candidate.pitches))
                )
                if len(tone_ids) != len(candidate.pitches):
                    tone_ids = [None] * len(candidate.pitches)
                parent_id = element_id
                if "::tone::" in element_id:
                    possible_parent, suffix = element_id.rsplit("::tone::", 1)
                    if suffix.isdigit():
                        parent_id = possible_parent
                if tone_index == 0 or "::tone::" in element_id:
                    candidate.id = parent_id
                tone_ids[tone_index] = (
                    element_id
                    if "::tone::" in element_id
                    else f"{parent_id}::tone::{tone_index}"
                )
                candidate._noteflow_tone_ids = tone_ids
            elif not any(
                child.tag.rsplit("}", 1)[-1] == "chord"
                for child in event
            ):
                candidate.id = element_id

    @staticmethod
    def _musicxml_element_matches(score, root):
        xml_parts = [
            element for element in root
            if element.tag.rsplit("}", 1)[-1] == "part"
        ]
        for part_index, xml_part in enumerate(xml_parts):
            if part_index >= len(score.parts):
                break
            part = score.parts[part_index]
            measures = list(part.getElementsByClass(stream.Measure))
            xml_measures = [
                element for element in xml_part
                if element.tag.rsplit("}", 1)[-1] == "measure"
            ]
            divisions = 1.0
            for measure_index_value, xml_measure in enumerate(xml_measures):
                if measure_index_value >= len(measures):
                    break
                measure = measures[measure_index_value]
                elements = list(measure.recurse().notesAndRests)
                cursor = 0.0
                last_chord_offset = None
                matched_chord_tones: dict[int, set[int]] = {}
                for event in xml_measure:
                    tag = event.tag.rsplit("}", 1)[-1]
                    if tag == "attributes":
                        value = next(
                            (
                                child.text for child in event
                                if child.tag.rsplit("}", 1)[-1] == "divisions"
                            ),
                            None,
                        )
                        if value:
                            divisions = float(value)
                    elif tag in {"backup", "forward"}:
                        duration = next(
                            (
                                child.text for child in event
                                if child.tag.rsplit("}", 1)[-1] == "duration"
                            ),
                            None,
                        )
                        if duration:
                            adjustment = float(duration) / divisions
                            cursor += adjustment if tag == "forward" else -adjustment
                            last_chord_offset = None
                    elif tag == "note":
                        is_chord_tone = any(
                            child.tag.rsplit("}", 1)[-1] == "chord"
                            for child in event
                        )
                        duration_text = next(
                            (
                                child.text for child in event
                                if child.tag.rsplit("}", 1)[-1] == "duration"
                            ),
                            None,
                        )
                        grace_element = next(
                            (
                                child for child in event
                                if child.tag.rsplit("}", 1)[-1] == "grace"
                            ),
                            None,
                        )
                        is_grace = grace_element is not None
                        quarter_length = (
                            float(duration_text) / divisions if duration_text else 0.0
                        )
                        pitch_element = next(
                            (
                                child for child in event
                                if child.tag.rsplit("}", 1)[-1] == "pitch"
                            ),
                            None,
                        )
                        rest_element = any(
                            child.tag.rsplit("}", 1)[-1] == "rest"
                            for child in event
                        )
                        voice_text = next(
                            (
                                child.text for child in event
                                if child.tag.rsplit("}", 1)[-1] == "voice"
                            ),
                            None,
                        )
                        step = alter = octave = None
                        if pitch_element is not None:
                            pitch_values = {
                                child.tag.rsplit("}", 1)[-1]: child.text
                                for child in pitch_element
                            }
                            step = pitch_values.get("step")
                            alter = float(pitch_values.get("alter") or 0)
                            octave = int(pitch_values["octave"]) if pitch_values.get("octave") else None

                        candidate = None
                        candidate_tone_index = None
                        event_offset = (
                            last_chord_offset
                            if is_chord_tone and last_chord_offset is not None
                            else cursor
                        )
                        for item in elements:
                            item_offset = float(item.getOffsetInHierarchy(measure))
                            if abs(item_offset - event_offset) > 0.0001:
                                continue
                            item_is_grace = bool(
                                isinstance(item, (Note, chord.Chord))
                                and getattr(item.duration, "isGrace", False)
                            )
                            if is_grace != item_is_grace:
                                continue
                            if is_grace:
                                if quarter_length != 0:
                                    continue
                            else:
                                if abs(float(item.duration.quarterLength) - quarter_length) > 0.0001:
                                    continue
                            item_voice = item.getContextByClass(stream.Voice)
                            if (
                                voice_text
                                and item_voice is not None
                                and item_voice.id is not None
                                and str(item_voice.id) != str(voice_text)
                            ):
                                continue
                            if rest_element:
                                if isinstance(item, Rest):
                                    candidate = item
                                    break
                            elif step is not None:
                                pitches = (
                                    item.pitches
                                    if isinstance(item, chord.Chord)
                                    else [item.pitch]
                                    if isinstance(item, Note)
                                    else []
                                )
                                matching_indices = [
                                    index
                                    for index, pitch_obj in enumerate(pitches)
                                    if pitch_obj.step == step
                                    and pitch_obj.octave == octave
                                    and float(
                                        pitch_obj.accidental.alter
                                        if pitch_obj.accidental
                                        else 0
                                    ) == alter
                                ]
                                if matching_indices:
                                    candidate = item
                                    if isinstance(item, chord.Chord):
                                        matched = matched_chord_tones.setdefault(id(item), set())
                                        candidate_tone_index = next(
                                            (
                                                index for index in matching_indices
                                                if index not in matched
                                            ),
                                            matching_indices[0],
                                        )
                                        matched.add(candidate_tone_index)
                                    break
                        if candidate is not None:
                            yield event, candidate, candidate_tone_index, is_chord_tone
                        if not is_chord_tone:
                            last_chord_offset = (
                                cursor if isinstance(candidate, chord.Chord) else None
                            )
                            cursor += quarter_length

    @staticmethod
    def serialize(score) -> str:
        MusicXMLService.assign_stable_ids(score)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "score.musicxml"
            score.write("musicxml", fp=str(path))
            root = ElementTree.parse(path).getroot()
            for event, element, tone_index, _ in MusicXMLService._musicxml_element_matches(
                score,
                root,
            ):
                if isinstance(element, chord.Chord) and tone_index is not None:
                    tone_ids = element._noteflow_tone_ids
                    tone_id = tone_ids[tone_index]
                    if tone_index == 0 and tone_id == f"{element.id}::tone::0":
                        event.set("id", str(element.id))
                    else:
                        event.set("id", str(tone_id))
                else:
                    event.set("id", str(element.id))
            musicxml = ElementTree.tostring(
                root,
                encoding="unicode",
                xml_declaration=True,
            )
        if "<score-partwise" not in musicxml:
            raise MusicXMLValidationError("Serialized result is not valid MusicXML")
        return musicxml

    @staticmethod
    def validate(musicxml: str, require_notes: bool = True) -> str:
        score = MusicXMLService.parse(musicxml, require_notes=require_notes)
        serialized = MusicXMLService.serialize(score)
        MusicXMLService.parse(serialized, require_notes=require_notes)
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
                    if not getattr(element, "_noteflow_source_id", None):
                        element._noteflow_source_id = current_id or None
                    if not current_id or current_id in used_ids:
                        number = {"rest": rest_index, "note": note_index, "chord": chord_index}[kind]
                        element.id = f"{part_id}-m{measure_number}-{kind}-{number + 1}"
                        if current_id and current_id in used_ids:
                            element.id = f"{element.id}-duplicate-{number + 1}"
                    else:
                        element.id = current_id
                    used_ids.add(str(element.id))
                    if isinstance(element, chord.Chord):
                        tone_ids = list(
                            getattr(element, "_noteflow_tone_ids", [])
                        )
                        if len(tone_ids) != len(element.pitches):
                            tone_ids = [None] * len(element.pitches)
                        for tone_index in range(len(element.pitches)):
                            tone_id = tone_ids[tone_index]
                            if not isinstance(tone_id, str) or not tone_id or tone_id in used_ids:
                                tone_id = f"{element.id}::tone::{tone_index}"
                            tone_ids[tone_index] = tone_id
                            used_ids.add(tone_id)
                        element._noteflow_tone_ids = tone_ids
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
                    dot_count = int(getattr(element.duration, "dots", 0) or 0)
                    is_grace = bool(getattr(element.duration, "isGrace", False))
                    grace_slash = bool(getattr(element.duration, "slash", False)) if is_grace else False
                    tie_obj = getattr(element, "tie", None)
                    tie = getattr(tie_obj, "type", None) if tie_obj is not None else None
                    tuplets = [
                        {
                            "type": getattr(tu, "type", None),
                            "actual_notes": getattr(tu, "tupletActual", None),
                            "normal_notes": getattr(tu, "tupletNormal", None),
                        }
                        for tu in getattr(element, "tuplets", [])
                    ]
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
                        "tone_ids": (
                            getattr(element, "_noteflow_tone_ids", None)
                            or [
                                f"{element_id}::tone::{index}"
                                for index, _ in enumerate(element.pitches)
                            ]
                        ) if isinstance(element, chord.Chord) else [],
                        "duration": float(element.duration.quarterLength),
                        "type": element.duration.type,
                        "dotted": dotted,
                        "dots": dot_count,
                        "grace": is_grace,
                        "slash": grace_slash,
                        "tie": tie,
                        "tuplets": tuplets,
                        "source_id": getattr(element, "_noteflow_source_id", None),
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
        if "::tone::" in element_id:
            element_id = element_id.rsplit("::tone::", 1)[0]
        for element in score.recurse().notesAndRests:
            if getattr(element, "id", None) == element_id:
                return element
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Musical element not found")

    @staticmethod
    def find_chord_tone(score, element_id: str):
        for element in score.recurse().notesAndRests:
            if not isinstance(element, chord.Chord):
                continue
            tone_ids = getattr(element, "_noteflow_tone_ids", [])
            if element_id in tone_ids:
                return element, tone_ids.index(element_id)
        return None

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
