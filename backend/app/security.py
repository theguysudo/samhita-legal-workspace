"""Passwords, JWT, encrypted file storage. Stdlib + cryptography + PyJWT."""
import hashlib
import hmac
import os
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


def issue_token(user_id: str, firm_id: str | None, token_version: int = 0) -> str:
    s = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "firm": firm_id,
        "ver": int(token_version),
        "iat": now,
        "exp": now + timedelta(minutes=s.jwt_expire_minutes),
    }
    return jwt.encode(payload, s.jwt_secret, algorithm="HS256")


def decode_token(token: str) -> dict:
    s = get_settings()
    return jwt.decode(token, s.jwt_secret, algorithms=["HS256"],
                      options={"require": ["sub", "iat", "exp"]})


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
    # O_EXCL|0600: never briefly world-readable and never overwrites an existing blob.
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as fh:
        fh.write(enc)
    return name, sha256_bytes(enc)


def load_encrypted(rel_path: str) -> bytes:
    # enc_path is a bare filename inside files_dir; reject absolute paths and traversal/symlink escapes.
    if not isinstance(rel_path, str) or not rel_path or "/" in rel_path or "\\" in rel_path or rel_path in (".", ".."):
        raise FileNotFoundError(rel_path)
    base = files_dir().resolve()
    path = (base / rel_path).resolve()
    if path.parent != base or not path.is_file():
        raise FileNotFoundError(rel_path)
    try:
        return _fernet().decrypt(path.read_bytes())
    except InvalidToken as exc:
        raise ValueError("encrypted file cannot be decrypted with the configured key") from exc


# ---- small encrypted strings (API keys managed from the Admin panel) --------

def encrypt_text(value: str) -> str:
    if not value:
        return ""
    return _fernet().encrypt(value.encode("utf-8")).decode("ascii")


def decrypt_text(token: str) -> str:
    if not token:
        return ""
    try:
        return _fernet().decrypt(token.encode("ascii")).decode("utf-8")
    except InvalidToken:
        return ""
