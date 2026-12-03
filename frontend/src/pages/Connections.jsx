/**
 * Database connections management
 */

import { useState, useEffect } from 'react';
import { connectionsAPI } from '../api/client';
import Modal from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState, InlineError } from '../components/States';
import { parseApiError } from '../utils/errors';
import { formatDateTime } from '../utils/format';
import { Heading } from '@astryxdesign/core/Text';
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
      <div className="page-container">
        <div className="loading-overlay" role="status">
          <div className="spinner spinner-lg" aria-hidden="true"></div>
          <span>Loading connections…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <Heading level={1}>Connections</Heading>
          <p>
            {connections.length} database{connections.length === 1 ? '' : 's'} configured
          </p>
        </div>
        <div className="page-header-actions">
          <Button
            id="btn-add-connection"
            label="Add connection"
            variant="primary"
            onClick={openCreate}
            icon={<HiOutlinePlus aria-hidden="true" />}
          />
        </div>
      </div>

      {connections.length === 0 ? (
        <div className="card">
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
        </div>
      ) : (
        <div className="connection-grid">
          {connections.map((conn) => (
            <div
              key={conn.id}
              className={`connection-card ${conn.is_active ? '' : 'connection-card-inactive'}`}
            >
              <div className="connection-card-header">
                <div>
                  <div className="connection-name">{conn.name}</div>
                  <div className="connection-host font-mono text-sm">
                    {conn.host}:{conn.port}/{conn.database_name}
                  </div>
                </div>
                <div className={`connection-type-icon ${conn.db_type}`}>
                  {conn.db_type === 'postgresql' ? 'PG' : 'MY'}
                </div>
              </div>

              <div className="connection-status">
                <StatusBadge status={conn.last_test_status} />
                {!conn.is_active && <StatusBadge status="inactive" label="inactive" />}
                {conn.last_tested_at && (
                  <span className="text-xs text-muted" style={{ marginLeft: 'auto' }}>
                    Tested {formatDateTime(conn.last_tested_at)}
                  </span>
                )}
              </div>

              {conn.last_test_status === 'failed' && conn.last_test_message && (
                <p className="text-xs text-danger mt-2">{conn.last_test_message}</p>
              )}

              <div className="connection-actions">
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
                <Button
                  label={`Delete connection ${conn.name}`}
                  aria-label={`Delete connection ${conn.name}`}
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  onClick={() => setConfirmDelete(conn)}
                  icon={<HiOutlineTrash aria-hidden="true" />}
                />
              </div>
            </div>
          ))}
        </div>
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
            {formErrors._form && <InlineError message={formErrors._form} />}
            <div className="form-group">
              <label className="form-label" htmlFor="input-conn-name">
                Connection name
              </label>
              <input
                id="input-conn-name"
                className="form-input"
                value={form.name}
                placeholder="Production database…"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                aria-invalid={formErrors.name ? 'true' : undefined}
                aria-describedby={formErrors.name ? 'err-conn-name' : undefined}
                required
              />
              {formErrors.name && (
                <span className="form-error" id="err-conn-name" role="alert">
                  {formErrors.name}
                </span>
              )}
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="input-conn-type">
                Database type
              </label>
              <select
                id="input-conn-type"
                className="form-input form-select"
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
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label" htmlFor="input-conn-host">
                  Host
                </label>
                <input
                  id="input-conn-host"
                  className="form-input"
                  value={form.host}
                  placeholder="localhost…"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setForm({ ...form, host: e.target.value })}
                  aria-invalid={formErrors.host ? 'true' : undefined}
                  aria-describedby={formErrors.host ? 'err-conn-host' : undefined}
                  required
                />
                {formErrors.host && (
                  <span className="form-error" id="err-conn-host" role="alert">
                    {formErrors.host}
                  </span>
                )}
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="input-port">
                  Port
                </label>
                <input
                  id="input-port"
                  className="form-input"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="65535"
                  value={form.port}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      port: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  aria-invalid={formErrors.port ? 'true' : undefined}
                  aria-describedby={formErrors.port ? 'err-conn-port' : 'hint-conn-port'}
                  required
                />
                {formErrors.port ? (
                  <span className="form-error" id="err-conn-port" role="alert">
                    {formErrors.port}
                  </span>
                ) : (
                  <span className="form-hint" id="hint-conn-port">
                    Whole number, 1–65535.
                  </span>
                )}
              </div>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="input-conn-db">
                Database name
              </label>
              <input
                id="input-conn-db"
                className="form-input"
                value={form.database_name}
                placeholder="mydb"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setForm({ ...form, database_name: e.target.value })}
                aria-invalid={formErrors.database_name ? 'true' : undefined}
                aria-describedby={formErrors.database_name ? 'err-conn-db' : undefined}
                required
              />
              {formErrors.database_name && (
                <span className="form-error" id="err-conn-db" role="alert">
                  {formErrors.database_name}
                </span>
              )}
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label" htmlFor="input-conn-user">
                  Username
                </label>
                <input
                  id="input-conn-user"
                  className="form-input"
                  value={form.username}
                  placeholder="postgres"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  aria-invalid={formErrors.username ? 'true' : undefined}
                  aria-describedby={formErrors.username ? 'err-conn-user' : undefined}
                  required
                />
                {formErrors.username && (
                  <span className="form-error" id="err-conn-user" role="alert">
                    {formErrors.username}
                  </span>
                )}
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="input-conn-pass">
                  Password
                </label>
                <input
                  id="input-conn-pass"
                  className="form-input"
                  type="password"
                  autoComplete={editConn ? 'off' : 'new-password'}
                  value={form.password}
                  placeholder={editConn ? 'Leave blank to keep…' : 'Enter password…'}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  aria-invalid={formErrors.password ? 'true' : undefined}
                  aria-describedby={formErrors.password ? 'err-conn-pass' : 'hint-conn-pass'}
                  required={!editConn}
                />
                {formErrors.password ? (
                  <span className="form-error" id="err-conn-pass" role="alert">
                    {formErrors.password}
                  </span>
                ) : (
                  <span className="form-hint" id="hint-conn-pass">
                    {editConn ? 'Leave blank to keep the stored password.' : 'Stored encrypted.'}
                  </span>
                )}
              </div>
            </div>
            <label className="form-checkbox">
              <input
                type="checkbox"
                checked={form.ssl_enabled}
                onChange={(e) => setForm({ ...form, ssl_enabled: e.target.checked })}
              />
              <span className="text-sm">Enable SSL</span>
            </label>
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
          <p className="text-sm">
            Delete <span className="font-semibold">{confirmDelete.name}</span> permanently?
          </p>
          <p className="text-sm text-muted">
            Stored credentials are removed. Past transfer history is preserved, while connections
            with active transfers cannot be deleted.
          </p>
        </Modal>
      )}
    </div>
  );
}

export default Connections;
