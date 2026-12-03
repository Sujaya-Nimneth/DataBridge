import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from './Dashboard';

const getDashboardMock = vi.fn();
const getActivityMock = vi.fn();
const getConnectionStatusesMock = vi.fn();

vi.mock('../api/client', () => ({
  monitoringAPI: {
    getDashboard: (...args) => getDashboardMock(...args),
    getActivity: (...args) => getActivityMock(...args),
    getConnectionStatuses: (...args) => getConnectionStatusesMock(...args),
  },
}));

const renderDashboard = () =>
  render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
  );

describe('Dashboard page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders KPI stats, recent activity, and connection health', async () => {
    getDashboardMock.mockResolvedValue({
      data: {
        total_connections: 3,
        active_connections: 2,
        total_transfers: 8,
        running_transfers: 1,
        completed_today: 4,
        failed_today: 0,
        total_rows_transferred: 12500,
        success_rate: 87.5,
      },
    });
    getActivityMock.mockResolvedValue({
      data: [
        {
          id: 't1',
          type: 'transfer',
          description: 'public.users → warehouse.users',
          status: 'completed',
          rows: 5000,
          timestamp: '2026-12-03T10:00:00Z',
        },
      ],
    });
    getConnectionStatusesMock.mockResolvedValue({
      data: [
        {
          id: 'c1',
          name: 'Prod PG',
          db_type: 'postgresql',
          status: 'success',
          last_tested_at: '2026-12-03T09:50:00Z',
        },
      ],
    });

    renderDashboard();

    const activityLink = await screen.findByRole('link', {
      name: 'public.users → warehouse.users',
    });
    expect(activityLink).toHaveAttribute('href', '/transfers/t1');
    expect(screen.getByText('Prod PG')).toBeInTheDocument();
    expect(screen.getByText('12,500')).toBeInTheDocument();
    expect(screen.getByText('87.5')).toBeInTheDocument();
    expect(screen.getByText('%')).toBeInTheDocument();
  });

  it('shows empty states when no transfers or connections exist', async () => {
    getDashboardMock.mockResolvedValue({
      data: {
        total_connections: 0,
        active_connections: 0,
        total_transfers: 0,
        running_transfers: 0,
        completed_today: 0,
        failed_today: 0,
        total_rows_transferred: 0,
        success_rate: 0,
      },
    });
    getActivityMock.mockResolvedValue({ data: [] });
    getConnectionStatusesMock.mockResolvedValue({ data: [] });

    renderDashboard();

    expect(await screen.findByText('No transfers yet')).toBeInTheDocument();
    expect(screen.getByText('No connections yet')).toBeInTheDocument();
  });
});
