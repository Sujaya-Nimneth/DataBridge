import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Monitoring from './Monitoring';

const useAuthMock = vi.fn();
const getDashboardMock = vi.fn();
const getMetricsMock = vi.fn();
const getConnectionStatusesMock = vi.fn();
const getActivityMock = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => useAuthMock(),
}));

vi.mock('../api/client', () => ({
  monitoringAPI: {
    getDashboard: (...args) => getDashboardMock(...args),
    getMetrics: (...args) => getMetricsMock(...args),
    getConnectionStatuses: (...args) => getConnectionStatusesMock(...args),
    getActivity: (...args) => getActivityMock(...args),
  },
}));

const renderMonitoring = () =>
  render(
    <MemoryRouter>
      <Monitoring />
    </MemoryRouter>,
  );

describe('Monitoring page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthMock.mockReturnValue({ user: { role: 'user' } });
    getDashboardMock.mockResolvedValue({
      data: {
        total_connections: 2,
        active_connections: 2,
        total_transfers: 5,
        running_transfers: 0,
        completed_today: 3,
        failed_today: 0,
        total_rows_transferred: 900,
        success_rate: 100,
      },
    });
    getMetricsMock.mockResolvedValue({
      data: {
        status_counts: { completed: 5 },
        daily_transfers: [{ date: '2026-12-03', count: 5 }],
        average_duration_seconds: 12,
      },
    });
    getConnectionStatusesMock.mockResolvedValue({
      data: [
        {
          id: 'c1',
          name: 'Demo PG',
          db_type: 'postgresql',
          status: 'success',
          last_tested_at: '2026-12-03T09:00:00Z',
        },
      ],
    });
    getActivityMock.mockResolvedValue({
      data: [
        {
          id: 't1',
          type: 'transfer',
          description: 'public.events → analytics.events',
          status: 'completed',
          rows: 900,
          timestamp: '2026-12-03T09:15:00Z',
        },
      ],
    });
  });

  it('shows All time status distribution, hides Users link for non-admins, and switches tabs', async () => {
    renderMonitoring();
    const user = userEvent.setup();

    expect(await screen.findByText('All time')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /connections/i }));
    expect(screen.getByText('Demo PG')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /activity log/i }));
    expect(screen.getByRole('link', { name: 'public.events → analytics.events' })).toHaveAttribute(
      'href',
      '/transfers/t1',
    );
  });

  it('exposes the Users admin link when signed in as an admin', async () => {
    useAuthMock.mockReturnValue({ user: { role: 'admin' } });
    renderMonitoring();

    expect(await screen.findByRole('link', { name: 'Users' })).toBeInTheDocument();
  });
});
