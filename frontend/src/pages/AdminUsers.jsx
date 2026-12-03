/**
 * Admin → Users. Promoted from a Monitoring tab to its own route so it
 * deep-links and has a predictable Back. Role-gated in the UI; the API also
 * enforces the admin role (403 otherwise).
 *
 * Built from the Astryx table page template: the Card frame holds a data-driven
 * Table; statuses use the shared StatusBadge (text + tint, never colour-only);
 * figures are right-aligned with Intl formatting. Data fetching, the role gate,
 * the aria-live finding and the Back link are unchanged.
 */

import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { adminAPI } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SkeletonRows, EmptyState, InlineError } from '../components/States';
import { StatusBadge } from '../components/StatusBadge';
import Modal from '../components/Modal';
import { Card } from '@astryxdesign/core/Card';
import { Heading, Text } from '@astryxdesign/core/Text';
import { VStack, HStack } from '@astryxdesign/core/Stack';
import { Button } from '@astryxdesign/core/Button';
import { Table, proportional, pixel } from '@astryxdesign/core/Table';
import { HiOutlineArrowLeft } from 'react-icons/hi';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const numberFormat = new Intl.NumberFormat();

const buildColumns = ({ currentUserId, busyId, onAction }) => [
  {
    key: 'full_name',
    header: 'Name',
    width: proportional(2, { minWidth: 140 }),
    renderCell: (u) => u.full_name || '–',
  },
  {
    key: 'email',
    header: 'Email',
    width: proportional(3, { minWidth: 240 }),
    renderCell: (u) => <Text color="secondary">{u.email}</Text>,
  },
  {
    key: 'role',
    header: 'Role',
    width: pixel(96),
    renderCell: (u) => <StatusBadge status={u.role} />,
  },
  {
    key: 'is_active',
    header: 'Status',
    width: pixel(96),
    renderCell: (u) => (
      <StatusBadge
        status={u.is_active ? 'active' : 'inactive'}
        label={u.is_active ? 'active' : 'inactive'}
      />
    ),
  },
  {
    key: 'connection_count',
    header: 'Connections',
    width: pixel(104),
    align: 'end',
    renderCell: (u) => numberFormat.format(u.connection_count),
  },
  {
    key: 'transfer_count',
    header: 'Transfers',
    width: pixel(96),
    align: 'end',
    renderCell: (u) => numberFormat.format(u.transfer_count),
  },
  {
    key: 'created_at',
    header: 'Joined',
    width: pixel(120),
    renderCell: (u) => <Text color="secondary">{dateFormat.format(new Date(u.created_at))}</Text>,
  },
  {
    key: 'actions',
    header: 'Actions',
    width: proportional(3, { minWidth: 290 }),
    renderCell: (u) =>
      u.id === currentUserId ? (
        <Text color="secondary">You</Text>
      ) : (
        <HStack gap={2} wrap="wrap">
          <Button
            size="sm"
            variant="secondary"
            label={u.role === 'admin' ? 'Remove admin' : 'Make admin'}
            isDisabled={busyId === u.id}
            onClick={() => onAction(u, u.role === 'admin' ? 'demote' : 'promote')}
          />
          <Button
            size="sm"
            variant={u.is_active ? 'secondary' : 'primary'}
            label={u.is_active ? 'Deactivate' : 'Activate'}
            isDisabled={busyId === u.id}
            onClick={() => onAction(u, u.is_active ? 'deactivate' : 'activate')}
          />
          <Button
            size="sm"
            variant="ghost"
            label="Revoke sessions"
            isDisabled={busyId === u.id}
            onClick={() => onAction(u, 'revoke')}
          />
        </HStack>
      ),
  },
];

function AdminUsers() {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [pendingConfirm, setPendingConfirm] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminAPI.listUsers();
      setUsers(res.data);
    } catch (err) {
      setError(
        err.response?.status === 403
          ? 'You need the admin role to see this page.'
          : "Couldn't load users.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') load();
    else setLoading(false);
  }, [user?.role]);

  const executeAction = async (target, action) => {
    setBusyId(target.id);
    try {
      if (action === 'revoke') {
        const res = await adminAPI.revokeSessions(target.id);
        const count = res.data?.revoked_count ?? 0;
        toast.success(
          `Revoked ${count} active session${count === 1 ? '' : 's'} for ${target.email}`,
        );
      } else {
        const payload =
          action === 'promote'
            ? { role: 'admin' }
            : action === 'demote'
              ? { role: 'user' }
              : action === 'deactivate'
                ? { is_active: false }
                : { is_active: true };
        const res = await adminAPI.updateUser(target.id, payload);
        setUsers((prev) => prev.map((row) => (row.id === target.id ? res.data : row)));
        toast.success(`Updated ${target.email}`);
      }
      setPendingConfirm(null);
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't update user.");
    } finally {
      setBusyId(null);
    }
  };

  const handleAction = (target, action) => {
    if (action === 'deactivate' || action === 'demote' || action === 'revoke') {
      setPendingConfirm({ target, action });
      return;
    }
    executeAction(target, action);
  };

  const columns = useMemo(
    () =>
      buildColumns({
        currentUserId: user?.id,
        busyId,
        onAction: handleAction,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.id, busyId],
  );

  if (user?.role !== 'admin') {
    return (
      <VStack gap={4} padding={4}>
        <Heading level={1}>Users</Heading>
        <Card>
          <EmptyState
            title="Admins only"
            action={<Button label="Back to dashboard" variant="secondary" href="/" />}
          >
            This page lists every account on the platform. Ask an admin if you need access.
          </EmptyState>
        </Card>
      </VStack>
    );
  }

  const confirmCopy =
    pendingConfirm?.action === 'deactivate'
      ? {
          title: `Deactivate ${pendingConfirm.target.email}?`,
          body: 'This prevents new sign-ins and immediately revokes all active refresh tokens.',
          confirmLabel: 'Deactivate',
        }
      : pendingConfirm?.action === 'demote'
        ? {
            title: `Remove admin role for ${pendingConfirm.target.email}?`,
            body: 'They will keep their connections and transfers but lose access to administration views.',
            confirmLabel: 'Remove admin',
          }
        : pendingConfirm?.action === 'revoke'
          ? {
              title: `Revoke sessions for ${pendingConfirm.target.email}?`,
              body: 'All active refresh tokens for this account will stop working immediately.',
              confirmLabel: 'Revoke sessions',
            }
          : null;

  return (
    <VStack gap={4} padding={4}>
      <HStack>
        <Button
          label="Monitoring"
          variant="ghost"
          size="sm"
          href="/monitoring"
          icon={<HiOutlineArrowLeft aria-hidden="true" />}
        />
      </HStack>

      <HStack gap={4} align="center" justify="between">
        <VStack gap={1}>
          <Heading level={1}>Users</Heading>
          <Text type="supporting" color="secondary" aria-live="polite">
            {loading
              ? 'Loading…'
              : `${numberFormat.format(users.length)} registered account${users.length === 1 ? '' : 's'}.`}
          </Text>
        </VStack>
        <Button label="Refresh" variant="secondary" onClick={load} isDisabled={loading} />
      </HStack>

      {error && <InlineError message={error} onRetry={load} />}

      <section aria-label="Registered users">
        <Card padding={0}>
          {loading ? (
            <SkeletonRows rows={4} />
          ) : error ? null : users.length === 0 ? (
            <EmptyState title="No users found">
              Accounts appear here once someone registers.
            </EmptyState>
          ) : (
            <Table
              data={users}
              columns={columns}
              idKey="id"
              density="compact"
              dividers="rows"
              hasHover
            />
          )}
        </Card>
      </section>

      {pendingConfirm && confirmCopy && (
        <Modal
          title={confirmCopy.title}
          onClose={() => setPendingConfirm(null)}
          footer={
            <>
              <Button label="Cancel" variant="secondary" onClick={() => setPendingConfirm(null)} />
              <Button
                label={confirmCopy.confirmLabel}
                variant="destructive"
                isDisabled={busyId === pendingConfirm.target.id}
                onClick={() => executeAction(pendingConfirm.target, pendingConfirm.action)}
              />
            </>
          }
        >
          <Text color="secondary">{confirmCopy.body}</Text>
        </Modal>
      )}
    </VStack>
  );
}

export default AdminUsers;
