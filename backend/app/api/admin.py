"""
Admin-only API routes.

Provides platform-wide user visibility and account administration (role
assignment, account activation/deactivation, and session revocation).
"""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.enums import UserRole
from app.models.connection import DatabaseConnection
from app.models.transfer import TransferJob
from app.models.user import User
from app.security import get_current_user
from app.services.auth_service import AuthService

router = APIRouter(prefix="/admin", tags=["Administration"])


async def require_admin(current_user: User = Depends(get_current_user)) -> User:
    """Dependency that rejects non-admin callers with 403."""
    if current_user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator role required",
        )
    return current_user


class AdminUserSummary(BaseModel):
    """Platform-wide user view for administrators."""

    id: UUID
    email: str
    full_name: str
    role: str
    is_active: bool
    created_at: datetime
    connection_count: int
    transfer_count: int


class AdminUserUpdate(BaseModel):
    """Fields an administrator can change on another user's account."""

    is_active: bool | None = None
    role: UserRole | None = None


class RevokeSessionsResponse(BaseModel):
    """Summary of revoked refresh tokens for a target user."""

    detail: str
    revoked_count: int


@router.get("/users", response_model=list[AdminUserSummary])
async def list_users(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """List platform users with their connection and transfer counts."""
    users = (
        (await db.execute(select(User).order_by(User.created_at.asc()).limit(limit).offset(offset)))
        .scalars()
        .all()
    )
    if not users:
        return []

    user_ids = [user.id for user in users]
    connection_counts: dict[UUID, int] = {
        row[0]: row[1]
        for row in (
            await db.execute(
                select(DatabaseConnection.user_id, func.count(DatabaseConnection.id))
                .where(DatabaseConnection.user_id.in_(user_ids))
                .group_by(DatabaseConnection.user_id)
            )
        ).all()
    }
    transfer_counts: dict[UUID, int] = {
        row[0]: row[1]
        for row in (
            await db.execute(
                select(TransferJob.user_id, func.count(TransferJob.id))
                .where(TransferJob.user_id.in_(user_ids))
                .group_by(TransferJob.user_id)
            )
        ).all()
    }

    return [
        AdminUserSummary(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=user.role.value,
            is_active=user.is_active,
            created_at=user.created_at,
            connection_count=connection_counts.get(user.id, 0),
            transfer_count=transfer_counts.get(user.id, 0),
        )
        for user in users
    ]


@router.patch("/users/{user_id}", response_model=AdminUserSummary)
async def update_user(
    user_id: UUID,
    body: AdminUserUpdate,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Update a user's active status or role (self-demotion/deactivation blocked)."""
    target = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    if target.id == admin.id and (
        body.is_active is False or (body.role is not None and body.role != UserRole.ADMIN)
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot deactivate or demote your own admin account",
        )

    if body.is_active is not None:
        target.is_active = body.is_active
    if body.role is not None:
        target.role = body.role

    if body.is_active is False:
        await AuthService(db).revoke_user_sessions(target.id)

    target.updated_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(target)

    conn_count = (
        await db.execute(
            select(func.count(DatabaseConnection.id)).where(DatabaseConnection.user_id == target.id)
        )
    ).scalar_one()
    transfer_count = (
        await db.execute(select(func.count(TransferJob.id)).where(TransferJob.user_id == target.id))
    ).scalar_one()

    return AdminUserSummary(
        id=target.id,
        email=target.email,
        full_name=target.full_name,
        role=target.role.value,
        is_active=target.is_active,
        created_at=target.created_at,
        connection_count=int(conn_count),
        transfer_count=int(transfer_count),
    )


@router.post("/users/{user_id}/revoke-sessions", response_model=RevokeSessionsResponse)
async def revoke_user_sessions(
    user_id: UUID,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Revoke all active refresh tokens for a user."""
    target = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    revoked_count = await AuthService(db).revoke_user_sessions(target.id)
    await db.commit()
    return RevokeSessionsResponse(detail="Sessions revoked", revoked_count=revoked_count)
