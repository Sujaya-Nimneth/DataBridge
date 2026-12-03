"""Admin user management API tests: listing, role updates, deactivation, session revocation."""

from uuid import UUID, uuid4

import pytest
from sqlalchemy import update

from app.enums import UserRole
from app.models.user import User

pytestmark = pytest.mark.asyncio


async def _register_and_login(
    client, email: str, password: str = "supersecret123", name: str = "User"
):
    res = await client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "full_name": name},
    )
    assert res.status_code == 201, res.text
    return res.json()


async def _make_admin(session_factory, user_id: str):
    async with session_factory() as db:
        await db.execute(update(User).where(User.id == UUID(user_id)).values(role=UserRole.ADMIN))
        await db.commit()


async def test_admin_endpoints_require_admin_role(client, auth_headers):
    res = await client.get("/api/admin/users", headers=auth_headers)
    assert res.status_code == 403

    patch_res = await client.patch(
        f"/api/admin/users/{uuid4()}",
        json={"is_active": False},
        headers=auth_headers,
    )
    assert patch_res.status_code == 403

    revoke_res = await client.post(
        f"/api/admin/users/{uuid4()}/revoke-sessions",
        headers=auth_headers,
    )
    assert revoke_res.status_code == 403


async def test_admin_user_lifecycle_and_self_protection(client, session_factory):
    admin_auth = await _register_and_login(client, "admin@example.com", name="Admin")
    member_auth = await _register_and_login(client, "member@example.com", name="Member")
    admin_id = admin_auth["user"]["id"]
    member_id = member_auth["user"]["id"]

    await _make_admin(session_factory, admin_id)
    admin_headers = {"Authorization": f"Bearer {admin_auth['access_token']}"}

    # Paginated listing returns both users cleanly
    listing = await client.get("/api/admin/users?limit=1&offset=0", headers=admin_headers)
    assert listing.status_code == 200
    assert len(listing.json()) == 1

    all_users = await client.get("/api/admin/users", headers=admin_headers)
    assert all_users.status_code == 200
    assert len(all_users.json()) == 2

    # Self-demotion and self-deactivation are blocked
    demote_self = await client.patch(
        f"/api/admin/users/{admin_id}",
        json={"role": "user"},
        headers=admin_headers,
    )
    assert demote_self.status_code == 400

    deactivate_self = await client.patch(
        f"/api/admin/users/{admin_id}",
        json={"is_active": False},
        headers=admin_headers,
    )
    assert deactivate_self.status_code == 400

    # Promote member -> admin, then demote back -> user
    promoted = await client.patch(
        f"/api/admin/users/{member_id}",
        json={"role": "admin"},
        headers=admin_headers,
    )
    assert promoted.status_code == 200
    assert promoted.json()["role"] == "admin"

    demoted = await client.patch(
        f"/api/admin/users/{member_id}",
        json={"role": "user"},
        headers=admin_headers,
    )
    assert demoted.status_code == 200
    assert demoted.json()["role"] == "user"

    # Deactivate member -> also revokes their refresh tokens
    deactivated = await client.patch(
        f"/api/admin/users/{member_id}",
        json={"is_active": False},
        headers=admin_headers,
    )
    assert deactivated.status_code == 200
    assert deactivated.json()["is_active"] is False

    refresh_after_deactivate = await client.post(
        "/api/auth/refresh",
        json={"refresh_token": member_auth["refresh_token"]},
    )
    assert refresh_after_deactivate.status_code == 401

    # Reactivate, re-login, then revoke sessions explicitly
    reactivated = await client.patch(
        f"/api/admin/users/{member_id}",
        json={"is_active": True},
        headers=admin_headers,
    )
    assert reactivated.status_code == 200
    assert reactivated.json()["is_active"] is True

    relogin = await client.post(
        "/api/auth/login",
        json={"email": "member@example.com", "password": "supersecret123"},
    )
    assert relogin.status_code == 200
    fresh_refresh = relogin.json()["refresh_token"]

    revoked = await client.post(
        f"/api/admin/users/{member_id}/revoke-sessions",
        headers=admin_headers,
    )
    assert revoked.status_code == 200
    assert revoked.json()["revoked_count"] >= 1

    refresh_after_revoke = await client.post(
        "/api/auth/refresh",
        json={"refresh_token": fresh_refresh},
    )
    assert refresh_after_revoke.status_code == 401

    # Missing user -> 404
    missing_patch = await client.patch(
        f"/api/admin/users/{uuid4()}",
        json={"is_active": False},
        headers=admin_headers,
    )
    assert missing_patch.status_code == 404

    missing_revoke = await client.post(
        f"/api/admin/users/{uuid4()}/revoke-sessions",
        headers=admin_headers,
    )
    assert missing_revoke.status_code == 404
