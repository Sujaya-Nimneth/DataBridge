import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Explorer from './Explorer';

const listConnectionsMock = vi.fn();
const getSchemasMock = vi.fn();
const getTablesMock = vi.fn();
const getColumnsMock = vi.fn();
const previewDataMock = vi.fn();

vi.mock('../api/client', () => ({
  connectionsAPI: {
    list: (...args) => listConnectionsMock(...args),
  },
  discoveryAPI: {
    getSchemas: (...args) => getSchemasMock(...args),
    getTables: (...args) => getTablesMock(...args),
    getColumns: (...args) => getColumnsMock(...args),
    previewData: (...args) => previewDataMock(...args),
  },
}));

const renderExplorer = () =>
  render(
    <MemoryRouter>
      <Explorer />
    </MemoryRouter>,
  );

describe('Explorer page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listConnectionsMock.mockResolvedValue({
      data: [{ id: 'c1', name: 'Prod PG', db_type: 'postgresql', is_active: true }],
    });
  });

  it('shows empty state instead of hanging when a connection has zero schemas', async () => {
    getSchemasMock.mockResolvedValue({ data: [] });
    renderExplorer();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: /Prod PG/i }));
    expect(await screen.findByText('No schemas found')).toBeInTheDocument();
  });

  it('renders boolean cells, filter input, and next/previous pagination in Data preview', async () => {
    getSchemasMock.mockResolvedValue({ data: [{ name: 'public', table_count: 1 }] });
    getTablesMock.mockResolvedValue({
      data: [{ name: 'users', schema_name: 'public', type: 'table' }],
    });
    getColumnsMock.mockResolvedValue({
      data: [
        { name: 'id', type: 'INTEGER', nullable: false, is_primary_key: true },
        { name: 'is_active', type: 'BOOLEAN', nullable: false, is_primary_key: false },
      ],
    });
    previewDataMock
      .mockResolvedValueOnce({
        data: {
          columns: ['id', 'is_active'],
          column_types: ['INTEGER', 'BOOLEAN'],
          rows: [
            [1, true],
            [2, false],
          ],
          total_rows: 100,
          page: 1,
          page_size: 50,
          has_more: true,
        },
      })
      .mockResolvedValueOnce({
        data: {
          columns: ['id', 'is_active'],
          column_types: ['INTEGER', 'BOOLEAN'],
          rows: [[51, true]],
          total_rows: 100,
          page: 2,
          page_size: 50,
          has_more: false,
        },
      });

    renderExplorer();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: /Prod PG/i }));
    await user.click(await screen.findByRole('button', { name: /public/i }));
    await user.click(await screen.findByRole('button', { name: /users/i }));

    await user.click(screen.getByRole('tab', { name: 'Data preview' }));

    expect(await screen.findByText('true')).toBeInTheDocument();
    expect(screen.getByText('false')).toBeInTheDocument();
    expect(screen.getByText(/page 1/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() =>
      expect(previewDataMock).toHaveBeenLastCalledWith(
        'c1',
        'users',
        { schema: 'public', page: 2, page_size: 50 },
        expect.any(AbortSignal),
      ),
    );
    expect(await screen.findByText(/page 2/i)).toBeInTheDocument();
  });
});
