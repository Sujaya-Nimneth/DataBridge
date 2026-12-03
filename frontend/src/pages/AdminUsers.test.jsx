import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import AdminUsers from './AdminUsers';

const useAuthMock = vi.fn();
const listUsersMock = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => useAuthMock(),
}));

vi.mock('../api/client', () => ({
  adminAPI: {
    listUsers: (...args) => listUsersMock(...args),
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

  it('renders user accounts table for administrators', async () => {
    useAuthMock.mockReturnValue({ user: { id: 'u1', role: 'admin' } });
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
        {
          id: 'u2',
          email: 'member@example.com',
          full_name: 'Team Member',
          role: 'user',
          is_active: false,
          created_at: '2026-12-02T00:00:00Z',
          connection_count: 0,
          transfer_count: 1,
        },
      ],
    });

    renderAdminUsers();

    expect(await screen.findByText('admin@example.com')).toBeInTheDocument();
    expect(screen.getByText('member@example.com')).toBeInTheDocument();
    expect(screen.getByText('2 registered accounts.')).toBeInTheDocument();
  });
});
