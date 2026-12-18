"""CLI: python -m app.cli seed [--no-reset] | reset | status."""
import sys

from .config import get_settings
from .seed import seed


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    cmd = argv[0] if argv else "seed"
    if cmd in ("seed", "reset"):
        res = seed(reset=True)
        s = get_settings()
        print(f"Seeded {s.db_path}")
        print(f"Imported {len(res.get('imported', []))} source files; local test password: {res.get('password')}")
        for u in res.get("users", []):
            print(f"  login: {u} / {res.get('password')}")
        return 0
    if cmd == "status":
        s = get_settings()
        print(f"db={s.db_path} storage={s.storage_dir} exists={s.db_path.exists()}")
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
