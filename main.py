"""Launch the Electron desktop application with the active Python runtime."""

import os
import subprocess
import sys
from pathlib import Path


def main() -> int:
    root = Path(__file__).resolve().parent
    executable = (
        root / "node_modules" / "electron" / "dist" / "electron.exe"
        if os.name == "nt"
        else root / "node_modules" / ".bin" / "electron"
    )
    if not executable.exists():
        package_dir = root / "node_modules" / "electron"
        if package_dir.exists():
            raise SystemExit(
                "Electron installation is incomplete: its executable is missing. "
                "Use Node.js 22.12.0 or newer, remove the incomplete node_modules folder, "
                "and run `pnpm install` (or `npm install`) again."
            )
        raise SystemExit(
            "Electron is not installed. Use Node.js 22.12.0 or newer, then run "
            "`pnpm install` (or `npm install`) in the project folder."
        )

    env = os.environ.copy()
    env["GROWTH_ANALYZER_PYTHON"] = sys.executable
    command = [str(executable), "."]
    return subprocess.call(command, cwd=root, env=env)


if __name__ == "__main__":
    raise SystemExit(main())
