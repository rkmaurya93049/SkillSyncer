import hmac
import os
import threading
import time
from collections import defaultdict, deque
from typing import Any

from fastapi import Header, HTTPException, Request, status

MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "10")) * 1024 * 1024
RATE_LIMIT_REQUESTS = int(os.getenv("RATE_LIMIT_PER_MIN", "12"))
RATE_LIMIT_WINDOW_SEC = 60.0

_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)
_rate_lock = threading.Lock()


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


def rate_limit(request: Request) -> None:
    """Enforce a simple sliding-window per-IP rate limit on expensive endpoints."""
    forwarded_for = request.headers.get("x-forwarded-for", "")
    client_ip = (
        forwarded_for.split(",")[0].strip()
        if forwarded_for
        else (request.client.host if request.client else "unknown")
    )

    now = time.monotonic()
    cutoff = now - RATE_LIMIT_WINDOW_SEC

    with _rate_lock:
        bucket = _rate_buckets[client_ip]
        while bucket and bucket[0] < cutoff:
            bucket.popleft()

        if len(bucket) >= RATE_LIMIT_REQUESTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please wait a minute before trying again.",
            )

        bucket.append(now)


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
