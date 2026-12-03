"""
Request context: per-request IDs and structured logging.

Every request gets an ID (from ``X-Request-ID`` when the caller supplies
one, generated otherwise) that is echoed in the response header and
attached to all log lines. Outside DEBUG mode logs are emitted as JSON so
log aggregators can index them without regex parsing.
"""

import json
import logging
import re
import sys
import time
import uuid
from contextvars import ContextVar

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")
_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_access_logger = logging.getLogger("app.access")


def _sanitize_request_id(raw: str | None) -> str:
    """Accept safe caller-supplied request IDs or generate a fresh one."""
    if raw and _REQUEST_ID_PATTERN.match(raw):
        return raw
    return uuid.uuid4().hex[:12]


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Attach a request ID and time every request at INFO level."""

    async def dispatch(self, request: Request, call_next):
        request_id = _sanitize_request_id(request.headers.get("X-Request-ID"))
        request.state.request_id = request_id
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        status_code = 500
        try:
            response = await call_next(request)
            status_code = response.status_code
        finally:
            elapsed_ms = (time.perf_counter() - started) * 1000
            level = logging.DEBUG if request.url.path == "/health" else logging.INFO
            _access_logger.log(
                level,
                "%s %s -> %d (%.1fms)",
                request.method,
                request.url.path,
                status_code,
                elapsed_ms,
            )
            request_id_var.reset(token)

        response.headers["X-Request-ID"] = request_id
        return response


class JsonFormatter(logging.Formatter):
    """Format log records as one JSON object per line."""

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "timestamp": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": request_id_var.get(),
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(debug: bool) -> None:
    """Human-friendly logs in debug, structured JSON logs otherwise."""
    handler = logging.StreamHandler(sys.stdout)
    if debug:
        handler.setFormatter(
            logging.Formatter("%(asctime)s - %(name)s - %(levelname)s - %(message)s")
        )
    else:
        handler.setFormatter(JsonFormatter())

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(logging.DEBUG if debug else logging.INFO)
