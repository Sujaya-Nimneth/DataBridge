import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Connections from './Connections';

const listMock = vi.fn();
const createMock = vi.fn();

vi.mock('../api/client', () => ({
  connectionsAPI: {
    list: (...args) => listMock(...args),
    create: (...args) => createMock(...args),
    update: vi.fn(),
    delete: vi.fn(),
    test: vi.fn(),
  },
}));

describe('Connections page validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listMock.mockResolvedValue({ data: [] });
  });

  it('maps backend 422 "body → field" details onto all form inputs', async () => {
    createMock.mockRejectedValue({
      response: {
        status: 422,
        data: {
          message: 'Validation error',
          details: [
            { field: 'body → name', message: 'String should have at least 1 character' },
            { field: 'body → database_name', message: 'Database name is required' },
            { field: 'body → username', message: 'Username is required' },
            { field: 'body → password', message: 'Password is required' },
          ],
        },
      },
    });

    render(<Connections />);
    const user = userEvent.setup();

    const addButtons = await screen.findAllByRole('button', { name: /add connection/i });
    await user.click(addButtons[0]);

    await user.click(document.getElementById('btn-save-connection'));

    await waitFor(() => {
      expect(screen.getByText('String should have at least 1 character')).toBeInTheDocument();
      expect(screen.getByText('Database name is required')).toBeInTheDocument();
      expect(screen.getByText('Username is required')).toBeInTheDocument();
      expect(screen.getByText('Password is required')).toBeInTheDocument();
    });
  });

  it('shows last_test_message inline when a connection test failed', async () => {
    listMock.mockResolvedValue({
      data: [
        {
          id: 'c-fail',
          name: 'Broken PG',
          db_type: 'postgresql',
          host: 'db.local',
          port: 5432,
          database_name: 'app',
          is_active: true,
          last_test_status: 'failed',
          last_test_message: 'Connection timed out after 5s',
          last_tested_at: '2026-12-03T10:00:00Z',
        },
      ],
    });

    render(<Connections />);

    expect(await screen.findByText('Connection timed out after 5s')).toBeInTheDocument();
  });
});
