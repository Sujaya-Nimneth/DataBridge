"""
Security hardening tests: filter denylist, identifier validation,
refresh-token rotation/revocation, rate limiting and error sanitisation.
"""

from app.rate_limit import limiter
from app.security import encrypt_value
from app.services.connection_service import _safe_connection_error
from app.sql_utils import (
    InvalidIdentifierError,
    UnsafeFilterError,
    validate_filter_query,
    validate_identifier,
)

# --- Filter hardening ---


def test_filter_rejects_dangerous_functions():
    for payload in (
        "id = 1 AND pg_sleep(10)",
        "id = 1 OR SLEEP(5)",
        "id = 1 AND BENCHMARK(5000000, MD5('x'))",
        "id = 1 AND WAITFOR DELAY '0:0:5'",
        "name = load_file('/etc/passwd')",
        "id = 1 AND pg_read_file('postgresql.conf') = 'x'",
        "set_config('statement_timeout', '0', true) = '0'",
        "pg_terminate_backend(123) = true",
        "dblink('host=evil', 'SELECT 1') IS NOT NULL",
        "get_lock('x', 10) = 1",
    ):
        try:
            validate_filter_query(payload)
        except UnsafeFilterError:
            continue
        raise AssertionError(f"filter should have been rejected: {payload}")


def test_filter_accepts_legitimate_predicates():
    assert validate_filter_query("score >= 50") == "score >= 50"
    assert validate_filter_query("name = 'alice' AND created_at > '2026-01-01'")


# --- Identifier validation ---


def test_validate_identifier_accepts_plain_names():
    assert validate_identifier("users", "table") == "users"
    assert validate_identifier("_order_items_2", "table") == "_order_items_2"


def test_validate_identifier_rejects_injection_attempts():
    for bad in (
        'users"; DROP TABLE x; --',
        "users` WHERE 1=1 --",
        "public.users",
        "user names",
        "users;--",
        "üser",
        "",
        "a" * 65,
    ):
        try:
            validate_identifier(bad, "table")
        except InvalidIdentifierError:
            continue
        raise AssertionError(f"identifier should have been rejected: {bad!r}")


async def test_transfer_create_rejects_malicious_table_name(client, auth_headers):
    """The schema layer bounces SQL smuggled through identifiers as a 422."""
    response = await client.post(
        "/api/transfers",
        headers=auth_headers,
        json={
            "source_connection_id": "00000000-0000-0000-0000-000000000000",
            "source_table": 'users"; DROP TABLE x; --',
            "target_connection_id": "00000000-0000-0000-0000-000000000000",
            "target_table": "users_copy",
        },
    )
    assert response.status_code == 422
    assert "identifiers must match" in response.text


async def test_transfer_create_rejects_malicious_column_mapping(client, auth_headers):
    response = await client.post(
        "/api/transfers",
        headers=auth_headers,
        json={
            "source_connection_id": "00000000-0000-0000-0000-000000000000",
            "source_table": "users",
            "target_connection_id": "00000000-0000-0000-0000-000000000000",
            "target_table": "users_copy",
            "column_mappings": {"id": "x`; DELETE FROM users; --"},
        },
    )
    assert response.status_code == 422


async def test_discovery_rejects_malicious_table_name(client, auth_headers):
    """Identifier errors surface as 400, not 500."""
    response = await client.post(
        "/api/connections",
        headers=auth_headers,
        json={
            "name": "local",
            "db_type": "postgresql",
            "host": "localhost",
            "port": 5432,
            "database_name": "app",
            "username": "app",
            "password": "secret",
        },
    )
    assert response.status_code == 201, response.text
    connection_id = response.json()["id"]

    response = await client.get(
        f'/api/discovery/{connection_id}/tables/evil";--/columns',
        headers=auth_headers,
    )
    assert response.status_code == 400
    assert "table_name" in response.json()["message"]


# --- Refresh token rotation & revocation ---


async def _register(client, email):
    response = await client.post(
        "/api/auth/register",
        json={"email": email, "password": "supersecret123", "full_name": "T"},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_refresh_token_rotates_and_reuse_revokes_everything(client):
    tokens = await _register(client, "rotate@example.com")

    first_refresh = await client.post(
        "/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )
    assert first_refresh.status_code == 200
    rotated = first_refresh.json()["refresh_token"]
    assert rotated != tokens["refresh_token"]

    # Replaying the original (now rotated) token must fail...
    replay = await client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert replay.status_code == 401

    # ...and reuse detection must have killed the rotated successor too.
    successor = await client.post("/api/auth/refresh", json={"refresh_token": rotated})
    assert successor.status_code == 401


async def test_logout_revokes_refresh_tokens(client):
    tokens = await _register(client, "logout@example.com")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    response = await client.post("/api/auth/logout", headers=headers)
    assert response.status_code == 200

    refresh = await client.post(
        "/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )
    assert refresh.status_code == 401


async def test_logout_requires_authentication(client):
    assert (await client.post("/api/auth/logout")).status_code == 401


# --- Rate limiting ---


async def test_login_rate_limit(client):
    was_enabled = limiter.enabled
    limiter.enabled = True
    limiter.reset()
    try:
        responses = [
            await client.post(
                "/api/auth/login",
                json={"email": "nobody@example.com", "password": "wrong-password"},
            )
            for _ in range(11)
        ]
        assert all(r.status_code in (401, 429) for r in responses)
        assert responses[-1].status_code == 429
        assert "Too many requests" in responses[-1].json()["message"]
        assert int(responses[-1].headers["Retry-After"]) >= 1
    finally:
        limiter.enabled = was_enabled
        limiter.reset()


# --- Error sanitisation ---


def test_safe_connection_error_scrubs_credentials():
    raw = (
        'connection to server at "postgres.example.com" (10.0.0.5), port 5432 failed: '
        'FATAL: password authentication failed for user "appuser"\n'
        "(postgresql://appuser:sup3rsecret@postgres.example.com:5432/app)"
    )
    safe = _safe_connection_error(raw)
    assert "sup3rsecret" not in safe
    assert "appuser" not in safe or "password authentication failed" in safe
    assert "\n" not in safe


def test_safe_connection_error_handles_empty():
    assert _safe_connection_error("") == "unable to reach the database"


def test_stored_credentials_remain_encrypted():
    from app.security import decrypt_value

    token = encrypt_value("s3cr3t-value")
    assert "s3cr3t-value" not in token
    assert decrypt_value(token) == "s3cr3t-value"


# --- Connection activation & admin role ---


async def _create_connection(client, headers, name="conn"):
    response = await client.post(
        "/api/connections",
        headers=headers,
        json={
            "name": name,
            "db_type": "postgresql",
            "host": "localhost",
            "port": 5432,
            "database_name": "app",
            "username": "app",
            "password": "secret",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_deactivated_connection_blocks_discovery(client, auth_headers):
    conn = await _create_connection(client, auth_headers)

    deactivate = await client.put(
        f"/api/connections/{conn['id']}", headers=auth_headers, json={"is_active": False}
    )
    assert deactivate.status_code == 200
    assert deactivate.json()["is_active"] is False

    schemas = await client.get(f"/api/discovery/{conn['id']}/schemas", headers=auth_headers)
    assert schemas.status_code == 400
    assert "deactivated" in schemas.json()["message"]

    reactivate = await client.put(
        f"/api/connections/{conn['id']}", headers=auth_headers, json={"is_active": True}
    )
    assert reactivate.json()["is_active"] is True


async def test_toggle_preserves_test_status(client, auth_headers):
    conn = await _create_connection(client, auth_headers)
    await client.post(f"/api/connections/{conn['id']}/test", headers=auth_headers)
    after_test = await client.get(f"/api/connections/{conn['id']}", headers=auth_headers)
    status_before = after_test.json()["last_test_status"]
    assert status_before in ("success", "failed")  # a test ran

    updated = await client.put(
        f"/api/connections/{conn['id']}", headers=auth_headers, json={"is_active": False}
    )
    # the toggle itself must not reset the recorded status
    assert updated.json()["last_test_status"] == status_before


async def test_admin_endpoints_require_admin_role(client, auth_headers):
    response = await client.get("/api/admin/users", headers=auth_headers)
    assert response.status_code == 403
    assert "Administrator" in response.json()["message"]


def test_settings_secret_and_fernet_validation():
    import pytest
    from cryptography.fernet import Fernet

    from app.config import DEFAULT_ENCRYPTION_KEY, DEFAULT_SECRET_KEY, Settings

    # Dev allows default Fernet key
    dev = Settings(
        DEBUG=True,
        SECRET_KEY=DEFAULT_SECRET_KEY,
        ENCRYPTION_KEY=DEFAULT_ENCRYPTION_KEY,
        _env_file=None,
    )
    assert dev.ENCRYPTION_KEY == DEFAULT_ENCRYPTION_KEY

    # Even in debug mode, an invalid non-Fernet key is rejected immediately
    with pytest.raises(ValueError, match="valid Fernet key"):
        Settings(
            DEBUG=True,
            SECRET_KEY=DEFAULT_SECRET_KEY,
            ENCRYPTION_KEY="not-a-valid-fernet-key",
            _env_file=None,
        )

    # Production rejects default/placeholder secrets
    with pytest.raises(ValueError, match="placeholder"):
        Settings(
            DEBUG=False,
            SECRET_KEY="a" * 32,
            ENCRYPTION_KEY=DEFAULT_ENCRYPTION_KEY,
            _env_file=None,
        )

    prod = Settings(
        DEBUG=False,
        SECRET_KEY="x" * 32,
        ENCRYPTION_KEY=Fernet.generate_key().decode(),
        _env_file=None,
    )
    assert prod.DEBUG is False


def test_ssrf_host_policy_blocks_metadata_and_private_hosts(monkeypatch):
    import pytest

    from app import network_safety
    from app.network_safety import UnsafeHostError, validate_remote_host

    # Cloud metadata is blocked even in DEBUG mode
    monkeypatch.setattr(network_safety.settings, "DEBUG", True)
    for bad in ("169.254.169.254", "metadata.google.internal", "100.100.100.200"):
        with pytest.raises(UnsafeHostError):
            validate_remote_host(bad, 5432)

    # Production blocks loopback/private/internal platform hosts by default
    monkeypatch.setattr(network_safety.settings, "DEBUG", False)
    monkeypatch.setattr(network_safety.settings, "ALLOW_PRIVATE_NETWORK_HOSTS", False)
    monkeypatch.setattr(network_safety.settings, "ALLOWED_INTERNAL_HOSTS", [])

    for bad in ("127.0.0.1", "10.0.0.5", "192.168.1.10", "localhost"):
        with pytest.raises(UnsafeHostError):
            validate_remote_host(bad, 5432)

    # DNS rebinding / hostname resolving to loopback is rejected
    monkeypatch.setattr(
        network_safety,
        "_resolve_ips",
        lambda host, _port: (
            [__import__("ipaddress").ip_address("127.0.0.1")] if host == "rebind.example" else []
        ),
    )
    with pytest.raises(UnsafeHostError):
        validate_remote_host("rebind.example", 5432)

    # Explicit allowlist permits named Docker demo host
    monkeypatch.setattr(network_safety.settings, "ALLOWED_INTERNAL_HOSTS", ["demo-postgres"])
    assert validate_remote_host("demo-postgres", 5432) == "demo-postgres"

    # Opt-in private network flag allows RFC1918 DBs
    monkeypatch.setattr(network_safety.settings, "ALLOW_PRIVATE_NETWORK_HOSTS", True)
    assert validate_remote_host("10.0.0.5", 5432) == "10.0.0.5"


async def test_connection_create_blocks_metadata_endpoint(client, auth_headers):
    response = await client.post(
        "/api/connections",
        headers=auth_headers,
        json={
            "name": "Metadata",
            "db_type": "postgresql",
            "host": "169.254.169.254",
            "port": 5432,
            "database_name": "app",
            "username": "app",
            "password": "secret",
        },
    )
    assert response.status_code == 400
    assert "metadata" in response.json()["message"].lower()


def test_get_client_ip_honours_trusted_proxies_only():
    from starlette.requests import Request

    from app.rate_limit import get_client_ip

    def _req(peer: str, headers: dict[str, str]):
        raw_headers = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
        scope = {
            "type": "http",
            "method": "POST",
            "path": "/api/auth/login",
            "headers": raw_headers,
            "client": (peer, 12345),
        }
        return Request(scope)

    # Untrusted peer cannot spoof X-Forwarded-For or X-Real-IP
    assert (
        get_client_ip(_req("203.0.113.50", {"X-Forwarded-For": "1.2.3.4", "X-Real-IP": "5.6.7.8"}))
        == "203.0.113.50"
    )

    # Trusted proxy (e.g. nginx on Docker bridge) resolves rightmost untrusted hop
    assert (
        get_client_ip(_req("172.18.0.5", {"X-Forwarded-For": "9.9.9.9, 198.51.100.7"}))
        == "198.51.100.7"
    )

    # Trusted proxy falls back to X-Real-IP if XFF is absent
    assert get_client_ip(_req("127.0.0.1", {"X-Real-IP": "198.51.100.42"})) == "198.51.100.42"
