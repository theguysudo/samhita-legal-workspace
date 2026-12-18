#!/usr/bin/env python3
"""Reset the local database + encrypted storage and import the supplied demo data.

Equivalent to:  cd backend && python -m app.cli seed
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.cli import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:] or ["seed"]))
