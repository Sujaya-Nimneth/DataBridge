"""Discovery endpoints, JSON serialization helpers, and promote_admin CLI tests."""

import datetime as dt
import decimal
import math
import uuid
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

from app.services.connection_service import ConnectionService
from app.services.discovery_service import _json_safe
from scripts import promote_admin

CONNECTION_PAYLOAD = {
    "name": "Local SQLite Source",
    "db_type": "postgresql",
    "host": "localhost",
    "port": 5432,
    "database_name": "app",
    "username": "postgres",
    "password": "secret",
    "ssl_enabled": False,
}


def _make_sqlite_source(db_path: Path):
    engine = create_engine(f"sqlite:///{db_path}")
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE customers ("
                "id INTEGER PRIMARY KEY, "
                "name TEXT NOT NULL, "
                "is_active BOOLEAN NOT NULL, "
                "balance REAL)"
            )
        )
        conn.execute(
            text(
                "CREATE TABLE orders ("
                "id INTEGER PRIMARY KEY, "
                "customer_id INTEGER REFERENCES customers(id), "
                "total REAL)"
            )
        )
        conn.execute(
            text(
                "CREATE VIEW active_customers AS SELECT id, name FROM customers WHERE is_active = 1"
            )
        )
        conn.execute(
            text(
                "INSERT INTO customers (id, name, is_active, balance) VALUES "
                "(1, 'Alice', 1, 12.5), "
                "(2, 'Bob', 0, 0.0), "
                "(3, 'Charlie', 1, 99.75)"
            )
        )
    return engine


def test_json_safe_handles_primitives_and_exotic_types():
    sample_uuid = uuid.uuid4()
    assert _json_safe(None) is None
    assert _json_safe("hello") == "hello"
    assert _json_safe(42) == 42
    assert _json_safe(True) is True

    assert _json_safe(3.5) == 3.5
    assert _json_safe(float("nan")) == "nan"
    assert _json_safe(float("inf")) == "inf"
    assert _json_safe(float("-inf")) == "-inf"

    assert _json_safe(decimal.Decimal("12.25")) == 12.25
    assert math.isnan(float(_json_safe(decimal.Decimal("NaN"))))
    long_dec = decimal.Decimal("123456789012345678901234567890.123456789")
    assert _json_safe(long_dec) == str(long_dec)

    assert _json_safe(dt.date(2026, 5, 1)) == "2026-05-01"
    assert _json_safe(dt.time(10, 30, 0)) == "10:30:00"
    assert _json_safe(dt.datetime(2026, 5, 1, 10, 30, tzinfo=dt.UTC)) == "2026-05-01T10:30:00+00:00"
    assert _json_safe(dt.timedelta(minutes=2, seconds=5)) == 125.0

    assert _json_safe(b"\x0a\xff") == "0aff"
    assert _json_safe(bytearray(b"\x01\x02")) == "0102"
    assert _json_safe(memoryview(b"\xfe")) == "fe"
    assert _json_safe(sample_uuid) == str(sample_uuid)

    class CustomObj:
        def __str__(self) -> str:
            return "custom-repr"

    assert _json_safe(CustomObj()) == "custom-repr"


@pytest.mark.asyncio
async def test_discovery_endpoints_full_flow(client, auth_headers, monkeypatch, tmp_path):
    remote_engine = _make_sqlite_source(tmp_path / "source.db")
    monkeypatch.setattr(ConnectionService, "get_sync_engine", lambda self, conn: remote_engine)

    try:
        conn_res = await client.post(
            "/api/connections", json=CONNECTION_PAYLOAD, headers=auth_headers
        )
        assert conn_res.status_code == 201
        conn_id = conn_res.json()["id"]

        schemas_res = await client.get(f"/api/discovery/{conn_id}/schemas", headers=auth_headers)
        assert schemas_res.status_code == 200
        schemas = schemas_res.json()
        assert any(s["name"] == "main" and s["table_count"] == 2 for s in schemas)

        tables_res = await client.get(
            f"/api/discovery/{conn_id}/tables",
            params={"schema": "main"},
            headers=auth_headers,
        )
        assert tables_res.status_code == 200
        tables = {t["name"]: t["type"] for t in tables_res.json()}
        assert tables["customers"] == "table"
        assert tables["orders"] == "table"
        assert tables["active_customers"] == "view"

        cols_res = await client.get(
            f"/api/discovery/{conn_id}/tables/orders/columns",
            params={"schema": "main"},
            headers=auth_headers,
        )
        assert cols_res.status_code == 200
        cols = {c["name"]: c for c in cols_res.json()}
        assert cols["id"]["is_primary_key"] is True
        assert cols["customer_id"]["is_foreign_key"] is True

        preview_res = await client.get(
            f"/api/discovery/{conn_id}/tables/customers/preview",
            params={"schema": "main", "page": 1, "page_size": 2, "filter_query": "is_active = 1"},
            headers=auth_headers,
        )
        assert preview_res.status_code == 200
        preview = preview_res.json()
        assert preview["columns"] == ["id", "name", "is_active", "balance"]
        assert preview["total_rows"] == 2
        assert preview["has_more"] is False
        assert [row[1] for row in preview["rows"]] == ["Alice", "Charlie"]

        bad_filter = await client.get(
            f"/api/discovery/{conn_id}/tables/customers/preview",
            params={"schema": "main", "filter_query": "1=1; DROP TABLE customers"},
            headers=auth_headers,
        )
        assert bad_filter.status_code == 400

        count_res = await client.get(
            f"/api/discovery/{conn_id}/tables/customers/count",
            params={"schema": "main"},
            headers=auth_headers,
        )
        assert count_res.status_code == 200
        assert count_res.json()["row_count"] == 3

        missing_res = await client.get(
            f"/api/discovery/{conn_id}/tables/nonexistent/preview",
            params={"schema": "main"},
            headers=auth_headers,
        )
        assert missing_res.status_code == 400
    finally:
        remote_engine.dispose()


@pytest.mark.asyncio
async def test_discovery_error_paths(client, auth_headers, monkeypatch):
    conn_res = await client.post("/api/connections", json=CONNECTION_PAYLOAD, headers=auth_headers)
    conn_id = conn_res.json()["id"]

    def _boom(self, conn):
        raise RuntimeError("connect failed at postgres://user:secret@db.internal:5432/app")

    monkeypatch.setattr(ConnectionService, "get_sync_engine", _boom)

    schemas_err = await client.get(f"/api/discovery/{conn_id}/schemas", headers=auth_headers)
    assert schemas_err.status_code == 400
    assert "secret" not in schemas_err.text

    tables_err = await client.get(
        f"/api/discovery/{conn_id}/tables", params={"schema": "public"}, headers=auth_headers
    )
    assert tables_err.status_code == 400

    cols_err = await client.get(
        f"/api/discovery/{conn_id}/tables/customers/columns",
        params={"schema": "public"},
        headers=auth_headers,
    )
    assert cols_err.status_code == 400

    count_err = await client.get(
        f"/api/discovery/{conn_id}/tables/customers/count",
        params={"schema": "public"},
        headers=auth_headers,
    )
    assert count_err.status_code == 400


def test_promote_admin_script(monkeypatch, tmp_path):
    db_file = tmp_path / "users.db"
    db_url = f"sqlite:///{db_file}"
    engine = create_engine(db_url)
    with engine.begin() as conn:
        conn.execute(
            text("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, role TEXT, updated_at TEXT)")
        )
        conn.execute(
            text("INSERT INTO users (id, email, role) VALUES ('u1', 'user@example.com', 'user')")
        )
    engine.dispose()

    monkeypatch.setattr(promote_admin.settings, "DATABASE_SYNC_URL", db_url)

    # Promotes matching user case-insensitively and tolerates whitespace
    assert promote_admin.promote("  User@Example.com ") == 0
    # Running again is idempotent
    assert promote_admin.promote("user@example.com") == 0
    # Unknown email returns exit code 1
    assert promote_admin.promote("missing@example.com") == 1
