import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import AdminUsers from './AdminUsers';

const useAuthMock = vi.fn();
const listUsersMock = vi.fn();
const updateUserMock = vi.fn();
const revokeSessionsMock = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => useAuthMock(),
}));

vi.mock('../api/client', () => ({
  adminAPI: {
    listUsers: (...args) => listUsersMock(...args),
    updateUser: (...args) => updateUserMock(...args),
    revokeSessions: (...args) => revokeSessionsMock(...args),
  },
}));

const renderAdminUsers = () =>
  render(
    <MemoryRouter>
      <AdminUsers />
    </MemoryRouter>,
  );

describe('AdminUsers page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('blocks non-admin users without requesting the admin API', () => {
    useAuthMock.mockReturnValue({ user: { id: 'u1', role: 'user' } });
    renderAdminUsers();

    expect(screen.getByText('Admins only')).toBeInTheDocument();
    expect(listUsersMock).not.toHaveBeenCalled();
  });

  it('renders user accounts table and supports role, active status, and session revocation', async () => {
    useAuthMock.mockReturnValue({ user: { id: 'u1', role: 'admin' } });
    const memberRow = {
      id: 'u2',
      email: 'member@example.com',
      full_name: 'Team Member',
      role: 'user',
      is_active: true,
      created_at: '2026-12-02T00:00:00Z',
      connection_count: 0,
      transfer_count: 1,
    };
    listUsersMock.mockResolvedValue({
      data: [
        {
          id: 'u1',
          email: 'admin@example.com',
          full_name: 'Admin User',
          role: 'admin',
          is_active: true,
          created_at: '2026-12-01T00:00:00Z',
          connection_count: 3,
          transfer_count: 7,
        },
        memberRow,
      ],
    });
    updateUserMock
      .mockResolvedValueOnce({ data: { ...memberRow, role: 'admin' } })
      .mockResolvedValueOnce({ data: { ...memberRow, role: 'admin', is_active: false } });
    revokeSessionsMock.mockResolvedValue({
      data: { detail: 'Sessions revoked', revoked_count: 2 },
    });

    renderAdminUsers();
    const user = userEvent.setup();

    expect(await screen.findByText('admin@example.com')).toBeInTheDocument();
    expect(screen.getByText('member@example.com')).toBeInTheDocument();
    expect(screen.getByText('2 registered accounts.')).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Make admin' }));
    await waitFor(() => {
      expect(updateUserMock).toHaveBeenCalledWith('u2', { role: 'admin' });
    });

    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const confirmDeactivate = screen.getAllByRole('button', { name: 'Deactivate' });
    await user.click(confirmDeactivate[confirmDeactivate.length - 1]);
    await waitFor(() => {
      expect(updateUserMock).toHaveBeenCalledWith('u2', { is_active: false });
    });

    await user.click(screen.getByRole('button', { name: 'Revoke sessions' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const confirmRevoke = screen.getAllByRole('button', { name: 'Revoke sessions' });
    await user.click(confirmRevoke[confirmRevoke.length - 1]);
    await waitFor(() => {
      expect(revokeSessionsMock).toHaveBeenCalledWith('u2');
    });
  });
});
