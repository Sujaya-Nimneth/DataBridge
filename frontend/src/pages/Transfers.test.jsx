import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Transfers from './Transfers';

const listTransfersMock = vi.fn();
const listConnectionsMock = vi.fn();
const getSchemasMock = vi.fn();
const getTablesMock = vi.fn();
const getColumnsMock = vi.fn();
const createTransferMock = vi.fn();

vi.mock('../api/client', () => ({
  transfersAPI: {
    list: (...args) => listTransfersMock(...args),
    create: (...args) => createTransferMock(...args),
    cancel: vi.fn(),
  },
  connectionsAPI: {
    list: (...args) => listConnectionsMock(...args),
  },
  discoveryAPI: {
    getSchemas: (...args) => getSchemasMock(...args),
    getTables: (...args) => getTablesMock(...args),
    getColumns: (...args) => getColumnsMock(...args),
  },
}));

const renderTransfers = () =>
  render(
    <MemoryRouter>
      <Transfers />
    </MemoryRouter>,
  );

describe('Transfers page wizard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listTransfersMock.mockResolvedValue({ data: [] });
    listConnectionsMock.mockResolvedValue({
      data: [
        { id: 'c1', name: 'Source PG', db_type: 'postgresql', is_active: true },
        { id: 'c2', name: 'Target MY', db_type: 'mysql', is_active: true },
      ],
    });
    getSchemasMock.mockResolvedValue({ data: [{ name: 'public', table_count: 1 }] });
    getTablesMock.mockResolvedValue({
      data: [{ name: 'orders', schema_name: 'public', type: 'table' }],
    });
    getColumnsMock.mockResolvedValue({
      data: [
        { name: 'id', type: 'INTEGER' },
        { name: 'email', type: 'TEXT' },
      ],
    });
  });

  it('auto-loads default schema tables, validates column mapping, and shows overwrite notice', async () => {
    renderTransfers();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: /New transfer/i }));

    // Step 1: selecting source connection auto-loads tables for the default schema
    await user.selectOptions(screen.getByLabelText('Source Connection'), 'c1');
    await waitFor(() => expect(getTablesMock).toHaveBeenCalledWith('c1', undefined));
    await user.selectOptions(screen.getByLabelText('Source Table'), 'orders');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Step 2: target & overwrite notice
    expect(screen.getByText(/rows are replaced atomically/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Target Connection'), 'c2');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Step 3: reject duplicate target column names
    expect(await screen.findByLabelText('Target name for email')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Target name for email'), 'id');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Target column names must be unique.')).toBeInTheDocument();

    // Fix rename and advance to Step 4 review
    await user.clear(screen.getByLabelText('Target name for email'));
    await user.type(screen.getByLabelText('Target name for email'), 'contact_email');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText(/existing rows will be replaced/i)).toBeInTheDocument();
  });
});
