import json
import shutil
import tempfile
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from zipfile import BadZipFile, ZipFile


@dataclass
class GrowthDataContents:
    archive_path: Path
    source_path: Path
    configuration: dict
    rate: dict
    manifest: dict


class GrowthDataService:
    """Validate and expose the self-contained contents of a .growthdata archive."""

    FORMAT = "growth-analyzer-data"
    FORMAT_VERSION = 1
    MAX_JSON_BYTES = 32 * 1024 * 1024
    MAX_SOURCE_BYTES = 1024 * 1024 * 1024

    @classmethod
    @contextmanager
    def open(cls, filepath: str | Path):
        archive_path = Path(filepath)
        if archive_path.suffix.lower() != ".growthdata":
            raise ValueError("Growth Analyzer data must use the .growthdata extension.")
        if not archive_path.is_file():
            raise ValueError(f"Growth Analyzer data does not exist: {archive_path}")

        try:
            with ZipFile(archive_path) as archive:
                manifest = cls._read_json(archive, "manifest.json")
                if manifest.get("format") != cls.FORMAT:
                    raise ValueError("The selected file is not Growth Analyzer data.")
                if manifest.get("format_version") != cls.FORMAT_VERSION:
                    raise ValueError(
                        "This Growth Analyzer data version is not supported."
                    )

                source = manifest.get("source") or {}
                source_member = str(source.get("archive_path") or "")
                source_filename = Path(str(source.get("filename") or "source.xlsx")).name
                if Path(source_filename).suffix.lower() not in {".xlsx", ".xls"}:
                    raise ValueError(
                        "The Growth Analyzer data does not contain a supported source workbook."
                    )
                source_info = cls._member_info(archive, source_member)
                if source_info.file_size > cls.MAX_SOURCE_BYTES:
                    raise ValueError("The embedded source workbook is too large.")

                analysis = manifest.get("analysis") or {}
                configuration = cls._read_json(
                    archive,
                    str(analysis.get("configuration_path") or "configuration.json"),
                )
                rate = cls._read_json(
                    archive,
                    str(analysis.get("rate_results_path") or "rate_results.json"),
                )

                with tempfile.TemporaryDirectory(prefix="growth-analyzer-data-") as directory:
                    source_path = Path(directory) / source_filename
                    with archive.open(source_info) as source_stream, source_path.open("wb") as output:
                        shutil.copyfileobj(source_stream, output, length=1024 * 1024)
                    yield GrowthDataContents(
                        archive_path=archive_path,
                        source_path=source_path,
                        configuration=configuration,
                        rate=rate,
                        manifest=manifest,
                    )
        except BadZipFile as error:
            raise ValueError("The selected .growthdata file is not a valid ZIP archive.") from error

    @classmethod
    def _read_json(cls, archive: ZipFile, member: str) -> dict:
        info = cls._member_info(archive, member)
        if info.file_size > cls.MAX_JSON_BYTES:
            raise ValueError(f"The archive entry is too large: {member}")
        try:
            value = json.loads(archive.read(info).decode("utf-8-sig"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ValueError(f"The archive entry is invalid JSON: {member}") from error
        if not isinstance(value, dict):
            raise ValueError(f"The archive entry must contain an object: {member}")
        return value

    @staticmethod
    def _member_info(archive: ZipFile, member: str):
        if not member:
            raise ValueError("The .growthdata archive is missing a required entry path.")
        try:
            info = archive.getinfo(member)
        except KeyError as error:
            raise ValueError(f"The .growthdata archive is missing: {member}") from error
        if info.is_dir():
            raise ValueError(f"The .growthdata archive entry is not a file: {member}")
        return info
