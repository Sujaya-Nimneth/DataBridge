"""
Per-IP rate limiting for abuse-prone endpoints (login, register, refresh).

Disabled in DEBUG mode so development and the test suite are unaffected;
production deployments always run with it enabled and backed by Redis.
"""

import ipaddress

from slowapi import Limiter
from starlette.requests import Request

from app.config import settings


def _is_trusted_proxy(peer_ip: str) -> bool:
    """Return True if the direct TCP peer belongs to a configured trusted proxy CIDR."""
    try:
        addr = ipaddress.ip_address(peer_ip)
    except ValueError:
        return False

    for raw_net in settings.TRUSTED_PROXY_IPS:
        try:
            if addr in ipaddress.ip_network(raw_net, strict=False):
                return True
        except ValueError:
            continue
    return False


def _valid_ip(candidate: str) -> str | None:
    try:
        return str(ipaddress.ip_address(candidate.strip()))
    except ValueError:
        return None


def get_client_ip(request: Request) -> str:
    """
    Resolve the caller's IP address, honouring proxy headers only from trusted proxies.

    Prefers the rightmost untrusted hop in ``X-Forwarded-For`` (falling back to
    ``X-Real-IP``) so spoofed client-supplied headers cannot bypass rate limits.
    """
    peer_ip = request.client.host if request.client and request.client.host else "127.0.0.1"
    if not _is_trusted_proxy(peer_ip):
        return peer_ip

    xff = request.headers.get("X-Forwarded-For", "")
    if xff:
        hops = [ip for part in xff.split(",") if (ip := _valid_ip(part))]
        for hop in reversed(hops):
            if not _is_trusted_proxy(hop):
                return hop
        if hops:
            return hops[0]

    x_real_ip = request.headers.get("X-Real-IP", "")
    if x_real_ip and (parsed := _valid_ip(x_real_ip)):
        return parsed

    return peer_ip


limiter = Limiter(
    key_func=get_client_ip,
    enabled=not settings.DEBUG,
    storage_uri="memory://" if settings.DEBUG else settings.REDIS_URL,
    in_memory_fallback_enabled=True,
)
