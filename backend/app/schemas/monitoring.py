"""
Pydantic response schemas for monitoring and metrics endpoints.
"""

from pydantic import BaseModel


class DashboardStatsResponse(BaseModel):
    """Aggregated dashboard statistics."""

    total_connections: int
    active_connections: int
    total_transfers: int
    running_transfers: int
    completed_today: int
    failed_today: int
    total_rows_transferred: int
    success_rate: float


class ConnectionStatusResponse(BaseModel):
    """Health summary of a database connection."""

    id: str
    name: str
    db_type: str
    status: str
    last_tested_at: str | None = None
    message: str | None = None


class ActivityItemResponse(BaseModel):
    """Recent transfer activity feed entry."""

    id: str
    type: str
    description: str
    status: str
    rows: int
    timestamp: str


class DailyTransferPoint(BaseModel):
    """Daily transfer count bucket."""

    date: str
    count: int


class MetricsResponse(BaseModel):
    """Operational transfer metrics."""

    status_counts: dict[str, int]
    daily_transfers: list[DailyTransferPoint]
    average_duration_seconds: float | None = None
