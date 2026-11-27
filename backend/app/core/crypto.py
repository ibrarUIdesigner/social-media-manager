"""AES-GCM encryption for social tokens at rest. Tokens are decrypted only inside
adapter calls and never returned by the API or written to logs."""

import base64
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings


class CryptoNotConfigured(Exception):
    pass


def _key() -> bytes:
    raw = get_settings().token_encryption_key
    if not raw:
        raise CryptoNotConfigured(
            "TOKEN_ENCRYPTION_KEY is not set. Generate one with: "
            'python -c "import secrets,base64;'
            'print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"'
        )
    key = base64.urlsafe_b64decode(raw)
    if len(key) != 32:
        raise CryptoNotConfigured("TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.")
    return key


def encrypt(plaintext: str) -> str:
    nonce = os.urandom(12)
    ct = AESGCM(_key()).encrypt(nonce, plaintext.encode(), None)
    return base64.urlsafe_b64encode(nonce + ct).decode()


def decrypt(blob: str) -> str:
    data = base64.urlsafe_b64decode(blob)
    return AESGCM(_key()).decrypt(data[:12], data[12:], None).decode()
