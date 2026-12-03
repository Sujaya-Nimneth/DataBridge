import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TransferDetail from './TransferDetail';

const getTransferMock = vi.fn();
const getLogsMock = vi.fn();
const cancelMock = vi.fn();
const deleteMock = vi.fn();

vi.mock('../api/client', () => ({
  transfersAPI: {
    get: (...args) => getTransferMock(...args),
    getLogs: (...args) => getLogsMock(...args),
    cancel: (...args) => cancelMock(...args),
    delete: (...args) => deleteMock(...args),
  },
}));

const renderDetail = (id = 't1') =>
  render(
    <MemoryRouter initialEntries={[`/transfers/${id}`]}>
      <Routes>
        <Route path="/transfers/:id" element={<TransferDetail />} />
      </Routes>
    </MemoryRouter>,
  );

describe('TransferDetail page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows progress and logs for a running job and allows cancelling after confirmation', async () => {
    getTransferMock.mockResolvedValue({
      data: {
        id: 't1',
        status: 'running',
        source_schema: 'public',
        source_table: 'orders',
        target_schema: 'analytics',
        target_table: 'orders',
        source_connection_name: 'Primary PG',
        target_connection_name: 'Replica PG',
        transferred_rows: 250,
        total_rows: 1000,
        progress_percent: 25,
        started_at: '2026-12-03T10:00:00Z',
        completed_at: null,
        error_message: null,
      },
    });
    getLogsMock.mockResolvedValue({
      data: [
        {
          id: 'l1',
          level: 'INFO',
          message: 'Copied batch 1 of 4',
          timestamp: '2026-12-03T10:00:05Z',
        },
      ],
    });
    cancelMock.mockResolvedValue({ data: { status: 'cancelled' } });

    renderDetail();
    const user = userEvent.setup();

    expect(await screen.findByText('Copied batch 1 of 4')).toBeInTheDocument();
    expect(screen.getByText(/Primary PG/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /cancel transfer/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    const confirmButtons = screen.getAllByRole('button', { name: /cancel transfer/i });
    await user.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(cancelMock).toHaveBeenCalledWith('t1');
    });
  });

  it('shows Re-run and Delete actions for completed jobs and renders empty state when missing', async () => {
    getTransferMock.mockResolvedValueOnce({
      data: {
        id: 't1',
        status: 'completed',
        source_connection_id: 'c1',
        target_connection_id: 'c2',
        source_schema: 'public',
        source_table: 'orders',
        target_schema: 'analytics',
        target_table: 'orders',
        source_connection_name: 'Primary PG',
        target_connection_name: 'Replica PG',
        transferred_rows: 1000,
        total_rows: 1000,
        progress_percent: 100,
        started_at: '2026-12-03T10:00:00Z',
        completed_at: '2026-12-03T10:00:08Z',
        error_message: null,
      },
    });
    getLogsMock.mockResolvedValueOnce({ data: [] });
    deleteMock.mockResolvedValueOnce({ data: { detail: 'Deleted' } });

    renderDetail('t1');
    const user = userEvent.setup();

    expect(await screen.findByRole('button', { name: /Re-run transfer/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Delete$/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete transfer' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('t1'));

    getTransferMock.mockRejectedValueOnce({ response: { status: 404 } });
    getLogsMock.mockRejectedValueOnce({ response: { status: 404 } });

    renderDetail('missing');
    expect(await screen.findByText('Transfer not found')).toBeInTheDocument();
  });
});
