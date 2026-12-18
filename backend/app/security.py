"""Passwords, JWT, encrypted file storage. Stdlib + cryptography + PyJWT."""
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
from cryptography.fernet import Fernet, InvalidToken

from .config import get_settings

_PBKDF2_ITERATIONS = 200_000


def password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, iters, salt_hex, dk_hex = stored.split("$")
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), int(iters))
        return hmac.compare_digest(dk.hex(), dk_hex)
    except Exception:
        return False


def issue_token(user_id: str, firm_id: str | None) -> str:
    s = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "firm": firm_id,
        "iat": now,
        "exp": now + timedelta(minutes=s.jwt_expire_minutes),
    }
    return jwt.encode(payload, s.jwt_secret, algorithm="HS256")


def decode_token(token: str) -> dict:
    s = get_settings()
    return jwt.decode(token, s.jwt_secret, algorithms=["HS256"])


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_token() -> str:
    return secrets.token_urlsafe(32)


def content_hash(blocks: list) -> str:
    import json

    return hashlib.sha256(json.dumps(blocks, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---- encrypted file store -------------------------------------------------

def _fernet() -> Fernet:
    return Fernet(get_settings().fernet_key.encode())


def files_dir() -> Path:
    d = get_settings().storage_dir / "files"
    d.mkdir(parents=True, exist_ok=True)
    return d


def save_encrypted(data: bytes) -> tuple[str, str]:
    """Encrypt bytes and return (relative enc_path, ciphertext_sha256)."""
    enc = _fernet().encrypt(data)
    name = f"{secrets.token_hex(16)}.enc"
    path = files_dir() / name
    path.write_bytes(enc)
    try:
        path.chmod(0o600)
    except OSError:  # pragma: no cover
        pass
    return name, sha256_bytes(enc)


def load_encrypted(rel_path: str) -> bytes:
    path = (files_dir() / rel_path).resolve()
    if files_dir().resolve() not in path.parents or not path.exists():
        raise FileNotFoundError(rel_path)
    try:
        return _fernet().decrypt(path.read_bytes())
    except InvalidToken as exc:
        raise ValueError("encrypted file cannot be decrypted with the configured key") from exc
