"""
SSRF and internal-network host validation for user-supplied database connections.

Cloud metadata endpoints are always rejected. Outside DEBUG mode, DataBridge's
own backing services (app PostgreSQL and Redis) are blocked, and private /
loopback / link-local addresses are rejected unless explicitly allowed via
``ALLOW_PRIVATE_NETWORK_HOSTS`` or ``ALLOWED_INTERNAL_HOSTS``.
"""

import ipaddress
import socket
from urllib.parse import urlparse

from sqlalchemy.engine import make_url

from app.config import settings

_METADATA_HOSTNAMES = frozenset(
    {
        "metadata.google.internal",
        "metadata.goog",
        "instance-data",
    }
)
_METADATA_NETWORKS = (
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("fe80::/10"),
    ipaddress.ip_network("100.100.100.200/32"),
    ipaddress.ip_network("fd00:ec2::254/128"),
)


class UnsafeHostError(ValueError):
    """Raised when a remote database host violates network safety policy."""


def _is_metadata_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    return any(ip in net for net in _METADATA_NETWORKS)


def _is_private_or_special_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _internal_service_endpoints() -> set[tuple[str, int]]:
    """Return (host, port) pairs for DataBridge's own app DB and Redis."""
    endpoints: set[tuple[str, int]] = set()
    for dsn in (settings.DATABASE_URL, settings.DATABASE_SYNC_URL):
        try:
            parsed = make_url(dsn)
            if parsed.host:
                endpoints.add((parsed.host.lower(), parsed.port or 5432))
        except Exception:
            pass
    try:
        redis_parsed = urlparse(settings.REDIS_URL)
        if redis_parsed.hostname:
            endpoints.add((redis_parsed.hostname.lower(), redis_parsed.port or 6379))
    except Exception:
        pass
    return endpoints


def _resolve_ips(host: str, port: int) -> list[ipaddress.IPv4Address | ipaddress.IPv6Address]:
    """Parse an IP literal or resolve DNS into IP addresses."""
    try:
        return [ipaddress.ip_address(host)]
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        return []

    ips: list[ipaddress.IPv4Address | ipaddress.IPv6Address] = []
    for info in infos:
        addr = str(info[4][0])
        # Strip IPv6 scope ID if present (e.g. fe80::1%eth0)
        addr_clean = addr.split("%", 1)[0]
        try:
            ips.append(ipaddress.ip_address(addr_clean))
        except ValueError:
            continue
    return ips


def validate_remote_host(host: str, port: int) -> str:
    """Validate that a user-supplied database host and port are safe to connect to."""
    candidate = (host or "").strip()
    if not candidate:
        raise UnsafeHostError("Host is required")

    lowered = candidate.lower().rstrip(".")
    if lowered in _METADATA_HOSTNAMES:
        raise UnsafeHostError(f"Host '{candidate}' is not permitted")

    resolved_ips = _resolve_ips(candidate, port)
    for ip in resolved_ips:
        if _is_metadata_ip(ip):
            raise UnsafeHostError(f"Host '{candidate}' resolves to a blocked metadata address")

    if settings.DEBUG:
        return candidate

    if (lowered, port) in _internal_service_endpoints():
        raise UnsafeHostError(
            f"Connecting to internal platform service '{candidate}:{port}' is not permitted"
        )

    allowlisted = {h.strip().lower() for h in settings.ALLOWED_INTERNAL_HOSTS if h.strip()}
    if settings.ALLOW_PRIVATE_NETWORK_HOSTS or lowered in allowlisted:
        return candidate

    for ip in resolved_ips:
        if _is_private_or_special_ip(ip):
            raise UnsafeHostError(
                f"Host '{candidate}' resolves to a private or non-routable address ({ip})"
            )

    return candidate
