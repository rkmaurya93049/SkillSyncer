import hmac
import os
from typing import Any

from fastapi import Header, HTTPException, status

MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "10")) * 1024 * 1024
_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def verify_api_key(x_api_key: str | None = Header(default=None, alias="X-API-Key")) -> None:
    """Require X-API-Key when SKILLSYNCER_API_KEY is configured."""
    expected = os.getenv("SKILLSYNCER_API_KEY", "").strip()
    if not expected:
        return

    if not x_api_key or not hmac.compare_digest(x_api_key.strip(), expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing API key.",
        )


def validate_upload_size(content: bytes, label: str) -> None:
    """Reject oversized uploads to protect memory on free-tier containers."""
    if len(content) > MAX_UPLOAD_BYTES:
        max_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"{label} exceeds the {max_mb} MB upload limit.",
        )


def sanitize_csv_cell(value: Any) -> Any:
    """Neutralize spreadsheet formula injection in exported CSV cells."""
    if isinstance(value, str) and value.startswith(_CSV_FORMULA_PREFIXES):
        return f"'{value}"
    return value
