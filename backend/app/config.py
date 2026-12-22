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
        # Only these AI services may receive case data. "demo" is local; nvidia/groq call the
        # configured external API and are only usable when their API key is set below.
        self.ai_allowed_services = [
            s.strip() for s in os.getenv("AI_ALLOWED_SERVICES", "demo,nvidia,groq").split(",") if s.strip()
        ]
        # NVIDIA NIM (OpenAI-compatible) — https://integrate.api.nvidia.com/v1
        self.nvidia_api_key = os.getenv("NVIDIA_API_KEY", "").strip()
        self.nvidia_model = os.getenv("NVIDIA_MODEL", "poolside/laguna-xs-2.1").strip()
        self.nvidia_base_url = os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1").rstrip("/")
        # Groq (OpenAI-compatible) — https://api.groq.com/openai/v1
        self.groq_api_key = os.getenv("GROQ_API_KEY", "").strip()
        self.groq_model = os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b").strip()
        self.groq_base_url = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
        # External AI provider timeout in seconds and max output tokens.
        self.ai_timeout_seconds = float(os.getenv("AI_TIMEOUT_SECONDS", "30"))
        self.ai_max_tokens = int(os.getenv("AI_MAX_TOKENS", "800"))
        # Writing / grammar check (Docs): a small fast model is enough; falls back to local rules.
        self.writing_provider = os.getenv("WRITING_PROVIDER", "groq").strip().lower() or "groq"
        self.writing_model = os.getenv("WRITING_MODEL", "").strip()
        self.writing_max_chars = max(500, int(os.getenv("WRITING_MAX_CHARS", "6000")))
        self.writing_max_tokens = max(200, int(os.getenv("WRITING_MAX_TOKENS", "1200")))
        self.demo_password = os.getenv("DEMO_PASSWORD", "samhita-demo")
        # Dedicated admin portal password (separate from the employee demo password).
        self.admin_password = os.getenv("ADMIN_PASSWORD", "change-me-local-admin-password")
        # Exa search (admin-configurable, server-side key only). Base URL is fixed to Exa's API.
        self.exa_api_key = os.getenv("EXA_API_KEY", "").strip()
        self.exa_enabled = os.getenv("EXA_ENABLED", "1").strip() not in ("0", "false", "False", "")
        self.exa_base_url = "https://api.exa.ai"
        # Transactional email for single-use invitation links. Brevo (free tier: 300/day) by default;
        # Resend is supported as an alternative. Configured in Admin → API services or via env.
        self.email_provider = (os.getenv("EMAIL_PROVIDER", "brevo").strip().lower() or "brevo")
        self.brevo_api_key = os.getenv("BREVO_API_KEY", "").strip()
        self.resend_api_key = os.getenv("RESEND_API_KEY", "").strip()
        self.email_from = os.getenv("EMAIL_FROM", "").strip()
        self.email_from_name = os.getenv("EMAIL_FROM_NAME", "Samhita Legal").strip()
        self.email_enabled = os.getenv("EMAIL_ENABLED", "1").strip() not in ("0", "false", "False", "")
        self.public_base_url = (os.getenv("PUBLIC_BASE_URL", "http://localhost:3000").strip() or "http://localhost:3000").rstrip("/")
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
