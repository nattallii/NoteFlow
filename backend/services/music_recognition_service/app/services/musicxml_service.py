from pathlib import Path
from xml.etree import ElementTree
import zipfile

from music21 import converter
from music21 import stream


class MusicXMLValidationError(Exception):
    pass


def validate_musicxml(path: Path) -> tuple[bool, str | None]:
    if not path.is_file() or path.stat().st_size == 0:
        raise MusicXMLValidationError("OMR did not produce a MusicXML file")
    try:
        ElementTree.parse(path)
        score = converter.parse(str(path), format="musicxml")
        if len(score.parts) == 0:
            raise MusicXMLValidationError("MusicXML contains no score parts")
        root = ElementTree.parse(path).getroot()
        if root.tag not in {"score-partwise", "score-timewise"}:
            raise MusicXMLValidationError("Output is not a valid MusicXML root")
        return True, None
    except Exception as exc:
        raise MusicXMLValidationError("Generated MusicXML could not be validated") from exc


def merge_musicxml(parts: list[Path], output: Path) -> None:
    normalized: list[Path] = []
    for index, part in enumerate(parts):
        if zipfile.is_zipfile(part):
            with zipfile.ZipFile(part) as archive:
                xml_members = [
                    name for name in archive.namelist()
                    if name.lower().endswith(".xml") and "container.xml" not in name.lower()
                ]
                if not xml_members:
                    raise MusicXMLValidationError("Compressed MXL file contains no MusicXML document")
                xml_data = archive.read(xml_members[0])
            normalized_path = output.parent / f"normalized-{index:04d}.musicxml"
            normalized_path.write_bytes(xml_data)
            normalized.append(normalized_path)
        else:
            normalized.append(part)

    parts = normalized
    if len(parts) == 1:
        output.write_bytes(parts[0].read_bytes())
        validate_musicxml(output)
        return

    combined = stream.Score()
    for index, path in enumerate(parts):
        page_score = converter.parse(str(path), format="musicxml")
        if index == 0:
            combined.metadata = page_score.metadata
        for part in page_score.parts:
            combined.insert(0, part)
    combined.write("musicxml", fp=str(output))
    validate_musicxml(output)
