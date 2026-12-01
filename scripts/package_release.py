"""Build the offline game ZIP. Run with Python 3.8+ from any directory."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
ROOT_FILES = (
    "index.html", "游玩说明.md", "README.md", "LICENSE", "THIRD_PARTY_NOTICES.md",
    "scripts/package_release.py", "scripts/plot_progression_curve.py",
)
FILE_TYPES = {
    "demo": {".html", ".js", ".css"},
    "station": {".js", ".cjs", ".css", ".md", ".txt", ".png", ".webp"},
    "完整游戏设计": {".html", ".md", ".json", ".jpg", ".png"},
    "tests": {".cjs", ".py", ".md"},
}
EXCLUDED_DIRS = {"__pycache__", "node_modules", "tmp", "temp", "dist", "build"}


def release_files():
    files = [ROOT / name for name in ROOT_FILES]
    for name, extensions in FILE_TYPES.items():
        folder = ROOT / name
        if not folder.is_dir():
            raise FileNotFoundError(folder)
        for directory, folders, names in os.walk(folder):
            folders[:] = [n for n in folders if n not in EXCLUDED_DIRS and not n.startswith((".", "~"))]
            for filename in names:
                path = Path(directory) / filename
                if not filename.startswith((".", "~")) and path.suffix.lower() in extensions:
                    files.append(path)
    return sorted(files, key=lambda p: p.relative_to(ROOT).as_posix())


def package(version):
    bundle = "star-rail-dice-" + version
    output_dir = ROOT / "dist"
    output_dir.mkdir(exist_ok=True)
    output = output_dir / (bundle + ".zip")
    with tempfile.NamedTemporaryFile(dir=output_dir, suffix=".tmp", delete=False) as handle:
        temporary = Path(handle.name)
    try:
        with ZipFile(temporary, "w") as archive:
            for path in release_files():
                name = bundle + "/" + path.relative_to(ROOT).as_posix()
                # Fixed DOS epoch, Unix file mode and path separator across platforms.
                info = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                archive.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=6)
        with ZipFile(temporary) as archive:
            broken = archive.testzip()
            if broken is not None:
                raise ValueError("ZIP CRC failed for " + broken)
        os.replace(temporary, output)
    finally:
        if temporary.exists():
            temporary.unlink()
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", nargs="?", default="v1.1.0", help="release tag, e.g. v1.1.0")
    args = parser.parse_args()
    if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?", args.version):
        parser.error("expected a version tag such as v1.0.0 or v1.0.0-rc.1")
    output = package(args.version)
    print(output)
    print("SHA-256 " + hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
