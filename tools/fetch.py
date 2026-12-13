"""Copy the source data and map tiles from Open GTA 6 Map. Run: python -m tools.fetch"""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = "https://github.com/fbritoferreira/gta6"
ZOOMS = range(5)


def git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def main():
    # ignore_cleanup_errors: Git marks its pack files read-only on Windows
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        git("clone", "--depth", "1", "--filter=blob:none", "--no-checkout", REPO, "src", cwd=tmp)
        src = Path(tmp, "src")
        git("sparse-checkout", "set", "--no-cone", "/public/data/locations.json", "/public/data/roads.json",
            *(f"/public/tiles/night/{z}/" for z in ZOOMS), cwd=src)
        git("checkout", cwd=src)
        commit = git("rev-parse", "HEAD", cwd=src)

        data = ROOT / "data" / "src"
        data.mkdir(parents=True, exist_ok=True)
        for name in ("locations.json", "roads.json"):
            shutil.copy(src / "public" / "data" / name, data / name)

        tiles = ROOT / "site" / "tiles"
        shutil.rmtree(tiles, ignore_errors=True)
        for z in ZOOMS:
            shutil.copytree(src / "public" / "tiles" / "night" / str(z), tiles / str(z))

    names = sorted(f"tiles/{p.parent.name}/{p.name}" for p in tiles.rglob("*.webp"))
    (ROOT / "site" / "tiles.json").write_text(json.dumps(names), encoding="utf-8")
    (ROOT / "data" / "SOURCE.txt").write_text(
        f"Map data from Open GTA 6 Map (fbritoferreira), CC BY 4.0, changed.\n{REPO}\n"
        f"https://creativecommons.org/licenses/by/4.0/\nCommit: {commit}\n", encoding="utf-8", newline="\n")
    print(len(names), "tiles,", round(sum(p.stat().st_size for p in tiles.rglob("*.webp")) / 1e6, 1), "MB, commit", commit)


if __name__ == "__main__":
    main()
