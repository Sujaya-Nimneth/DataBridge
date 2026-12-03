/**
 * Database connections management
 */

import { useState, useEffect } from 'react';
import { connectionsAPI } from '../api/client';
import Modal from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/States';
import { parseApiError } from '../utils/errors';
import { formatDateTime } from '../utils/format';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import toast from 'react-hot-toast';
import {
  HiOutlinePlus,
  HiOutlinePencil,
  HiOutlineTrash,
  HiOutlineStatusOnline,
  HiOutlineDatabase,
} from 'react-icons/hi';

const FIELD_INPUT_IDS = {
  name: 'input-conn-name',
  host: 'input-conn-host',
  port: 'input-port',
  database_name: 'input-conn-db',
  username: 'input-conn-user',
  password: 'input-conn-pass',
};

function Connections() {
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editConn, setEditConn] = useState(null);
  const [testing, setTesting] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [form, setForm] = useState({
    name: '',
    db_type: 'postgresql',
    host: '',
    port: 5432,
    database_name: '',
    username: '',
    password: '',
    ssl_enabled: false,
  });

  useEffect(() => {
    loadConnections();
  }, []);

  const loadConnections = async () => {
    try {
      const res = await connectionsAPI.list();
      setConnections(res.data);
    } catch {
      toast.error('Failed to load connections');
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setForm({
      name: '',
      db_type: 'postgresql',
      host: '',
      port: 5432,
      database_name: '',
      username: '',
      password: '',
      ssl_enabled: false,
    });
    setEditConn(null);
  };

  const openCreate = () => {
    resetForm();
    setFormErrors({});
    setShowModal(true);
  };

  const openEdit = (conn) => {
    setForm({
      name: conn.name,
      db_type: conn.db_type,
      host: conn.host,
      port: conn.port,
      database_name: conn.database_name,
      username: conn.username,
      password: '',
      ssl_enabled: conn.ssl_enabled,
    });
    setFormErrors({});
    setEditConn(conn);
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormErrors({});

    const port = Number(form.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setFormErrors({ port: 'Enter a whole number between 1 and 65535.' });
      document.getElementById('input-port')?.focus();
      return;
    }

    try {
      if (editConn) {
        const updateData = { ...form, port };
        if (!updateData.password) delete updateData.password;
        await connectionsAPI.update(editConn.id, updateData);
        toast.success('Connection updated');
      } else {
        await connectionsAPI.create({ ...form, port });
        toast.success('Connection created');
      }
      setShowModal(false);
      loadConnections();
    } catch (err) {
      const { fieldErrors, message } = parseApiError(err, 'Check the fields and try again.');
      if (Object.keys(fieldErrors).length > 0) {
        const hasUnmapped = Object.keys(fieldErrors).some((key) => !FIELD_INPUT_IDS[key]);
        setFormErrors(hasUnmapped ? { ...fieldErrors, _form: message } : fieldErrors);
        const firstInputKey = Object.keys(fieldErrors).find((key) => FIELD_INPUT_IDS[key]);
        if (firstInputKey) {
          document.getElementById(FIELD_INPUT_IDS[firstInputKey])?.focus();
        }
      } else {
        setFormErrors({ _form: message });
        toast.error(message);
      }
    }
  };

  const handleDelete = async (id) => {
    try {
      await connectionsAPI.delete(id);
      toast.success('Connection deleted');
      setConfirmDelete(null);
      loadConnections();
    } catch (err) {
      const message = err.response?.data?.message;
      if (err.response?.status === 409) {
        toast.error(message || 'Connections with transfer history cannot be deleted');
      } else {
        toast.error('Failed to delete connection');
      }
      setConfirmDelete(null);
    }
  };

  const handleToggleActive = async (conn) => {
    try {
      await connectionsAPI.update(conn.id, { is_active: !conn.is_active });
      toast.success(conn.is_active ? 'Connection deactivated' : 'Connection activated');
      loadConnections();
    } catch {
      toast.error('Failed to update connection');
    }
  };

  const handleTest = async (id) => {
    setTesting(id);
    try {
      const res = await connectionsAPI.test(id);
      if (res.data.success) {
        toast.success(`Connected! (${res.data.latency_ms}ms)`);
      } else {
        toast.error(res.data.message);
      }
      loadConnections();
    } catch {
      toast.error('Connection test failed');
    } finally {
      setTesting(null);
    }
  };

  if (loading) {
    return (
      <VStack gap={4} padding={4}>
        <HStack justify="center" padding={8} role="status">
          <div className="spinner spinner-lg" aria-hidden="true" />
          <Text color="secondary">Loading connections…</Text>
        </HStack>
      </VStack>
    );
  }

  return (
    <VStack gap={4} padding={4}>
      <HStack justify="between" align="start" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={1}>Connections</Heading>
          <Text color="secondary">
            {connections.length} database{connections.length === 1 ? '' : 's'} configured
          </Text>
        </VStack>
        <Button
          id="btn-add-connection"
          label="Add connection"
          variant="primary"
          onClick={openCreate}
          icon={<HiOutlinePlus aria-hidden="true" />}
        />
      </HStack>

      {connections.length === 0 ? (
        <Card>
          <EmptyState
            icon={HiOutlineDatabase}
            title="No connections yet"
            action={
              <Button
                label="Add connection"
                variant="primary"
                onClick={openCreate}
                icon={<HiOutlinePlus aria-hidden="true" />}
              />
            }
          >
            Add a PostgreSQL or MySQL database to start exploring and moving data.
          </EmptyState>
        </Card>
      ) : (
        <Grid columns={{ minWidth: 320, max: 3 }} gap={4}>
          {connections.map((conn) => (
            <Card key={conn.id} variant={conn.is_active ? 'default' : 'muted'}>
              <VStack gap={3}>
                <HStack justify="between" align="start" gap={2}>
                  <VStack gap={0.5}>
                    <Text weight="semibold" size="lg">
                      {conn.name}
                    </Text>
                    <Text type="code" color="secondary" maxLines={1}>
                      {conn.host}:{conn.port}/{conn.database_name}
                    </Text>
                  </VStack>
                  <Badge
                    variant={conn.db_type === 'postgresql' ? 'info' : 'accent'}
                    label={conn.db_type === 'postgresql' ? 'PG' : 'MY'}
                  />
                </HStack>

                <HStack justify="between" align="center" wrap="wrap" gap={2}>
                  <HStack gap={2} align="center">
                    <StatusBadge status={conn.last_test_status} />
                    {!conn.is_active && <StatusBadge status="inactive" label="inactive" />}
                  </HStack>
                  {conn.last_tested_at && (
                    <Text type="supporting" color="secondary">
                      Tested {formatDateTime(conn.last_tested_at)}
                    </Text>
                  )}
                </HStack>

                {conn.last_test_status === 'failed' && conn.last_test_message && (
                  <Banner
                    status="error"
                    title={conn.last_test_message}
                    collapsible={false}
                    container="card"
                  />
                )}

                <HStack justify="between" align="center" wrap="wrap" gap={2}>
                  <HStack gap={2} align="center">
                    <Button
                      id={`btn-test-${conn.id}`}
                      label="Test"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleTest(conn.id)}
                      isLoading={testing === conn.id}
                      icon={<HiOutlineStatusOnline aria-hidden="true" />}
                    />
                    <Button
                      label="Edit"
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(conn)}
                      icon={<HiOutlinePencil aria-hidden="true" />}
                    />
                    <Button
                      label={conn.is_active ? 'Deactivate' : 'Activate'}
                      variant="ghost"
                      size="sm"
                      onClick={() => handleToggleActive(conn)}
                      tooltip={conn.is_active ? 'Deactivate connection' : 'Activate connection'}
                    />
                  </HStack>
                  <Button
                    label={`Delete connection ${conn.name}`}
                    aria-label={`Delete connection ${conn.name}`}
                    variant="ghost"
                    size="sm"
                    isIconOnly
                    onClick={() => setConfirmDelete(conn)}
                    icon={<HiOutlineTrash aria-hidden="true" />}
                  />
                </HStack>
              </VStack>
            </Card>
          ))}
        </Grid>
      )}

      {/* Create/Edit Modal */}
      {showModal && (
        <Modal
          title={editConn ? 'Edit Connection' : 'New Connection'}
          onClose={() => setShowModal(false)}
          footer={
            <>
              <Button label="Cancel" variant="secondary" onClick={() => setShowModal(false)} />
              <Button
                id="btn-save-connection"
                label={editConn ? 'Save changes' : 'Add connection'}
                variant="primary"
                type="submit"
                form="connection-form"
              />
            </>
          }
        >
          <form id="connection-form" onSubmit={handleSubmit} noValidate>
            <VStack gap={3}>
              {formErrors._form && (
                <Banner
                  status="error"
                  role="alert"
                  title={formErrors._form}
                  collapsible={false}
                  container="card"
                />
              )}

              <TextInput
                id="input-conn-name"
                label="Connection name"
                placeholder="Production database…"
                autoComplete="off"
                hasSpellCheck={false}
                isRequired
                width="100%"
                value={form.name}
                onChange={(val) => setForm({ ...form, name: val })}
                status={formErrors.name ? { type: 'error', message: formErrors.name } : undefined}
              />

              <VStack gap={1}>
                <Text as="label" type="label" htmlFor="input-conn-type">
                  Database type
                </Text>
                <select
                  id="input-conn-type"
                  className="app-select"
                  value={form.db_type}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      db_type: e.target.value,
                      port: e.target.value === 'postgresql' ? 5432 : 3306,
                    })
                  }
                  disabled={!!editConn}
                >
                  <option value="postgresql">PostgreSQL</option>
                  <option value="mysql">MySQL</option>
                </select>
              </VStack>

              <Grid columns={{ minWidth: 160, max: 2 }} gap={3}>
                <TextInput
                  id="input-conn-host"
                  label="Host"
                  placeholder="localhost…"
                  autoComplete="off"
                  hasSpellCheck={false}
                  isRequired
                  width="100%"
                  value={form.host}
                  onChange={(val) => setForm({ ...form, host: val })}
                  status={formErrors.host ? { type: 'error', message: formErrors.host } : undefined}
                />
                <TextInput
                  id="input-port"
                  label="Port"
                  inputMode="numeric"
                  description="Whole number, 1–65535."
                  isRequired
                  width="100%"
                  value={String(form.port ?? '')}
                  onChange={(val) => {
                    const digits = val.replace(/\D/g, '');
                    setForm({
                      ...form,
                      port: digits === '' ? '' : Number(digits),
                    });
                  }}
                  status={formErrors.port ? { type: 'error', message: formErrors.port } : undefined}
                />
              </Grid>

              <TextInput
                id="input-conn-db"
                label="Database name"
                placeholder="mydb"
                autoComplete="off"
                hasSpellCheck={false}
                isRequired
                width="100%"
                value={form.database_name}
                onChange={(val) => setForm({ ...form, database_name: val })}
                status={
                  formErrors.database_name
                    ? { type: 'error', message: formErrors.database_name }
                    : undefined
                }
              />

              <Grid columns={{ minWidth: 160, max: 2 }} gap={3}>
                <TextInput
                  id="input-conn-user"
                  label="Username"
                  placeholder="postgres"
                  autoComplete="off"
                  hasSpellCheck={false}
                  isRequired
                  width="100%"
                  value={form.username}
                  onChange={(val) => setForm({ ...form, username: val })}
                  status={
                    formErrors.username
                      ? { type: 'error', message: formErrors.username }
                      : undefined
                  }
                />
                <TextInput
                  id="input-conn-pass"
                  label="Password"
                  type="password"
                  autoComplete={editConn ? 'off' : 'new-password'}
                  placeholder={editConn ? 'Leave blank to keep…' : 'Enter password…'}
                  description={
                    editConn ? 'Leave blank to keep the stored password.' : 'Stored encrypted.'
                  }
                  isRequired={!editConn}
                  width="100%"
                  value={form.password}
                  onChange={(val) => setForm({ ...form, password: val })}
                  status={
                    formErrors.password
                      ? { type: 'error', message: formErrors.password }
                      : undefined
                  }
                />
              </Grid>

              <CheckboxInput
                label="Enable SSL"
                value={form.ssl_enabled}
                onChange={(checked) => setForm({ ...form, ssl_enabled: checked })}
              />
            </VStack>
          </form>
        </Modal>
      )}
      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <Modal
          title="Delete Connection"
          maxWidth="440px"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <Button
                label="Keep connection"
                variant="secondary"
                onClick={() => setConfirmDelete(null)}
              />
              <Button
                id="btn-confirm-delete"
                label="Delete connection"
                variant="destructive"
                onClick={() => handleDelete(confirmDelete.id)}
              />
            </>
          }
        >
          <VStack gap={2}>
            <Text>
              Delete <Text weight="semibold">{confirmDelete.name}</Text> permanently?
            </Text>
            <Text type="supporting" color="secondary">
              Stored credentials are removed. Past transfer history is preserved, while connections
              with active transfers cannot be deleted.
            </Text>
          </VStack>
        </Modal>
      )}
    </VStack>
  );
}

export default Connections;
