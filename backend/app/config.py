"""Local configuration. Stdlib env parsing; no external config service."""
import os
import secrets
from pathlib import Path

from cryptography.fernet import Fernet

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = BACKEND_DIR.parent


def _load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def _secret_key_file(path: Path, factory) -> str:
    """Persist a generated local secret with 0600 permissions when no env key is set."""
    if path.exists():
        try:
            os.chmod(path, 0o600)
        except OSError:  # pragma: no cover
            pass
        value = path.read_text(encoding="utf-8").strip()
        if value:
            return value
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = factory()
    value = raw.decode() if isinstance(raw, bytes) else raw
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        # Another process won the creation race; use its key instead of overwriting it.
        return path.read_text(encoding="utf-8").strip()
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(value)
    return value


class Settings:
    def __init__(self) -> None:
        _load_dotenv(BACKEND_DIR / ".env")
        self.backend_dir = BACKEND_DIR
        self.repo_dir = REPO_DIR
        self.sample_dir = Path(os.getenv("VAIDH_SAMPLE_DIR", str(REPO_DIR / "sample_data")))
        self.db_path = Path(os.getenv("VAIDH_DB_PATH", str(BACKEND_DIR / "data" / "vaidh.db")))
        env = os.getenv("VAIDH_ENV", "development")
        self.env = env
        self.storage_dir = Path(os.getenv("VAIDH_STORAGE_DIR", str(BACKEND_DIR / "storage")))
        self.jwt_secret = os.getenv("JWT_SECRET") or _secret_key_file(
            self.storage_dir / ".jwt_secret", lambda: secrets.token_urlsafe(48)
        )
        self.fernet_key = os.getenv("FERNET_KEY") or _secret_key_file(
            self.storage_dir / ".fernet_key", lambda: Fernet.generate_key().decode()
        )
        self.jwt_expire_minutes = int(os.getenv("JWT_EXPIRE_MINUTES", "720"))
        self.max_upload_bytes = int(os.getenv("MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))
        self.invitation_ttl_hours = int(os.getenv("INVITATION_TTL_HOURS", "24"))
        # Only these AI services may receive case data. Demo mode is the only one wired up.
        self.ai_allowed_services = [
            s.strip() for s in os.getenv("AI_ALLOWED_SERVICES", "demo").split(",") if s.strip()
        ]
        self.demo_password = os.getenv("DEMO_PASSWORD", "samhita-demo")
        # Explicit origins only: wildcard + credentials is unsafe and rejected by browsers.
        self.cors_origins = [
            s.strip()
            for s in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
            if s.strip() and s.strip() != "*"
        ]


_settings = None


def get_settings() -> Settings:
    global _settings
    if _settings is None:
        _settings = Settings()
    return _settings


def reload_settings() -> Settings:
    global _settings
    _settings = Settings()
    return _settings
