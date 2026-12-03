/**
 * Transfer jobs - creation wizard and history
 */

import { useState, useEffect, useCallback } from 'react';
import { connectionsAPI, discoveryAPI, transfersAPI } from '../api/client';
import { useLocation, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { usePolling } from '../hooks/usePolling';
import Modal from '../components/Modal';
import { TabList } from '../components/Tabs';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/States';
import { formatDuration, formatNumber } from '../utils/format';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional } from '@astryxdesign/core/Table';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import {
  HiOutlinePlus,
  HiOutlinePlay,
  HiOutlineStop,
  HiOutlineEye,
  HiOutlineArrowRight,
  HiOutlineSwitchHorizontal,
  HiOutlineTrash,
} from 'react-icons/hi';

const PAGE_SIZE = 50;
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const formatRows = (n) => (n === null || n === undefined ? '?' : formatNumber(n));

function Transfers() {
  const [transfers, setTransfers] = useState([]);
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [confirmCancel, setConfirmCancel] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [wizardErrors, setWizardErrors] = useState([]);
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const newParam = searchParams.get('new');
  const statusFilter = searchParams.get('status') || 'all';
  const sourceTableState = location.state?.sourceTable;

  // Wizard form state
  const [wizardForm, setWizardForm] = useState({
    source_connection_id: '',
    source_schema: '',
    source_table: '',
    target_connection_id: '',
    target_schema: '',
    target_table: '',
    filter_query: '',
    create_target_table: true,
  });
  const [sourceSchemas, setSourceSchemas] = useState([]);
  const [sourceTables, setSourceTables] = useState([]);
  const [targetSchemas, setTargetSchemas] = useState([]);
  const [tablesLoading, setTablesLoading] = useState(false);

  // Column mapping state: { include: {col: bool}, rename: {col: string} }
  const [sourceColumns, setSourceColumns] = useState([]);
  const [columnsLoading, setColumnsLoading] = useState(false);
  const [columnSelection, setColumnSelection] = useState({
    include: {},
    rename: {},
  });

  const buildListParams = useCallback(
    (offset = 0) => ({
      ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
      limit: PAGE_SIZE,
      offset,
    }),
    [statusFilter],
  );

  const loadData = useCallback(
    async ({ offset = 0, append = false } = {}) => {
      if (append) setLoadingMore(true);
      try {
        const requests = [transfersAPI.list(buildListParams(offset))];
        if (!append) requests.push(connectionsAPI.list());
        const [txRes, connRes] = await Promise.all(requests);
        setTransfers((prev) => (append ? [...prev, ...txRes.data] : txRes.data));
        setHasMore(txRes.data.length === PAGE_SIZE);
        if (connRes) setConnections(connRes.data);
      } catch {
        toast.error('Failed to load transfers');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [buildListParams],
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (sourceTableState) {
      setWizardForm((prev) => ({
        ...prev,
        source_connection_id: sourceTableState.connId,
        source_schema: sourceTableState.schema || '',
        source_table: sourceTableState.tableName,
      }));
      loadSchemas(sourceTableState.connId, setSourceSchemas);
      loadTables(sourceTableState.connId, sourceTableState.schema || '', setSourceTables);
      setShowWizard(true);
      setWizardStep(2);
    } else if (newParam === '1') {
      const source = searchParams.get('source') || '';
      const target = searchParams.get('target') || '';
      const sourceSchema = searchParams.get('source_schema') || '';
      const sourceTable = searchParams.get('source_table') || '';
      const targetSchema = searchParams.get('target_schema') || '';
      const targetTable = searchParams.get('target_table') || '';
      if (source || target || sourceTable || targetTable) {
        setWizardForm((prev) => ({
          ...prev,
          source_connection_id: source,
          source_schema: sourceSchema,
          source_table: sourceTable,
          target_connection_id: target,
          target_schema: targetSchema,
          target_table: targetTable,
        }));
        if (source) {
          loadSchemas(source, setSourceSchemas);
          loadTables(source, sourceSchema, setSourceTables);
        }
        if (target) {
          loadSchemas(target, setTargetSchemas);
        }
      }
      setShowWizard(true);
      setWizardStep(1);
    }
    // Deep-link prefill only needs to run when navigation state / query changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTableState, newParam]);

  // Poll for running transfers, honouring the URL filter.
  const hasRunning = transfers.some((t) => t.status === 'running' || t.status === 'pending');
  usePolling(
    async (signal) => {
      const res = await transfersAPI.list(buildListParams(0), signal);
      setTransfers(res.data);
      setHasMore(res.data.length === PAGE_SIZE);
    },
    5000,
    hasRunning,
  );

  const loadSchemas = async (connId, setter) => {
    if (!connId) return;
    try {
      const res = await discoveryAPI.getSchemas(connId);
      setter(res.data);
    } catch {
      toast.error('Failed to load schemas');
    }
  };

  const loadTables = async (connId, schema, setter) => {
    if (!connId) return;
    setTablesLoading(true);
    try {
      const res = await discoveryAPI.getTables(connId, schema || undefined);
      setter(res.data);
    } catch {
      toast.error('Failed to load tables');
      setter([]);
    } finally {
      setTablesLoading(false);
    }
  };

  const loadColumns = async () => {
    if (!wizardForm.source_connection_id || !wizardForm.source_table) return;
    setColumnsLoading(true);
    try {
      const res = await discoveryAPI.getColumns(
        wizardForm.source_connection_id,
        wizardForm.source_table,
        wizardForm.source_schema || undefined,
      );
      setSourceColumns(res.data);
      setColumnSelection({
        include: Object.fromEntries(res.data.map((c) => [c.name, true])),
        rename: {},
      });
    } catch {
      toast.error('Failed to load columns');
      setSourceColumns([]);
    } finally {
      setColumnsLoading(false);
    }
  };

  const buildColumnMappings = () => {
    const included = sourceColumns.filter((c) => columnSelection.include[c.name]);
    if (included.length === sourceColumns.length) {
      const renamed = included.filter((c) => columnSelection.rename[c.name]);
      if (renamed.length === 0) return null; // transfer everything as-is
    }
    return Object.fromEntries(
      included.map((c) => [c.name, columnSelection.rename[c.name]?.trim() || c.name]),
    );
  };

  const handleCreateTransfer = async () => {
    if (submitting) return;
    setWizardErrors([]);
    setSubmitting(true);
    try {
      const payload = {
        source_connection_id: wizardForm.source_connection_id,
        source_schema: wizardForm.source_schema || null,
        source_table: wizardForm.source_table,
        target_connection_id: wizardForm.target_connection_id,
        target_schema: wizardForm.target_schema || null,
        target_table: wizardForm.target_table || wizardForm.source_table,
        filter_query: wizardForm.filter_query || null,
        create_target_table: wizardForm.create_target_table,
        column_mappings: buildColumnMappings(),
      };
      await transfersAPI.create(payload);
      toast.success('Transfer started');
      setShowWizard(false);
      if (newParam === '1') setSearchParams({}, { replace: true });
      setWizardStep(1);
      setWizardForm({
        source_connection_id: '',
        source_schema: '',
        source_table: '',
        target_connection_id: '',
        target_schema: '',
        target_table: '',
        filter_query: '',
        create_target_table: true,
      });
      setSourceColumns([]);
      setColumnSelection({ include: {}, rename: {} });
      loadData();
    } catch (err) {
      const details = err.response?.data?.details;
      if (Array.isArray(details) && details.length > 0) {
        setWizardErrors(details.map((d) => `${d.field}: ${d.message}`));
        toast.error('Please fix the highlighted fields');
      } else {
        const msg = err.response?.data?.message || 'Failed to create transfer';
        setWizardErrors([msg]);
        toast.error(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Reload the list whenever the URL status filter changes (deep-linkable).
  useEffect(() => {
    if (!loading) loadData();
    // loadData is recreated per render; the filter value is the real trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  // Warn before a reload/tab close while an unsaved wizard is open.
  useEffect(() => {
    if (!showWizard) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [showWizard]);

  const cancelTransfer = async (id) => {
    try {
      await transfersAPI.cancel(id);
      toast.success('Transfer cancelled');
      setConfirmCancel(null);
      loadData();
    } catch {
      toast.error('Failed to cancel transfer');
    }
  };

  const deleteTransfer = async (id) => {
    try {
      await transfersAPI.delete(id);
      toast.success('Transfer deleted');
      setConfirmDelete(null);
      setTransfers((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete transfer');
    }
  };

  if (loading) {
    return (
      <VStack gap={4} padding={4}>
        <HStack justify="center" padding={8} role="status">
          <div className="spinner spinner-lg" aria-hidden="true" />
          <Text color="secondary">Loading transfers…</Text>
        </HStack>
      </VStack>
    );
  }

  const setStatusFilter = (value) => {
    setSearchParams(value === 'all' ? {} : { status: value }, { replace: true });
  };

  const wizardHasContent = Boolean(
    wizardForm.source_table ||
    wizardForm.target_table ||
    wizardForm.filter_query ||
    wizardForm.target_connection_id,
  );

  const closeWizard = () => {
    setConfirmDiscard(false);
    setShowWizard(false);
    // Clear the deep link so a refresh does not reopen the wizard.
    if (newParam === '1') setSearchParams({}, { replace: true });
  };

  const requestCloseWizard = () => {
    if (wizardHasContent) setConfirmDiscard(true);
    else closeWizard();
  };

  const statusTabs = [
    { id: 'all', label: 'All' },
    { id: 'pending', label: 'Pending' },
    { id: 'running', label: 'Running' },
    { id: 'completed', label: 'Completed' },
    { id: 'failed', label: 'Failed' },
    { id: 'cancelled', label: 'Cancelled' },
  ];

  const transferColumns = [
    {
      key: 'source',
      header: 'Source',
      width: proportional(2, { minWidth: 160 }),
      renderCell: (tx) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{tx.source_connection_name || 'Unknown'}</Text>
          <Text type="code" size="sm" color="secondary">
            {tx.source_table}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'arrow',
      header: '',
      width: pixel(36),
      align: 'center',
      renderCell: () => <HiOutlineArrowRight aria-hidden="true" />,
    },
    {
      key: 'target',
      header: 'Target',
      width: proportional(2, { minWidth: 160 }),
      renderCell: (tx) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{tx.target_connection_name || 'Unknown'}</Text>
          <Text type="code" size="sm" color="secondary">
            {tx.target_table}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(110),
      renderCell: (tx) => <StatusBadge status={tx.status} />,
    },
    {
      key: 'progress',
      header: 'Progress',
      width: proportional(2, { minWidth: 170 }),
      renderCell: (tx) =>
        tx.status === 'running' ? (
          <VStack gap={1}>
            <ProgressBar
              label={`Progress of ${tx.source_table} transfer`}
              value={tx.transferred_rows ?? 0}
              max={tx.total_rows ?? 0}
              isLabelHidden
              variant="accent"
            />
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {formatRows(tx.transferred_rows)} / {formatRows(tx.total_rows)} rows
            </Text>
          </VStack>
        ) : tx.status === 'completed' ? (
          <Text type="supporting" hasTabularNumbers>
            {formatRows(tx.transferred_rows)} rows
          </Text>
        ) : (
          <Text type="supporting" color="secondary">
            –
          </Text>
        ),
    },
    {
      key: 'duration',
      header: 'Duration',
      width: pixel(96),
      renderCell: (tx) => (
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {formatDuration(tx.started_at, tx.completed_at)}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(104),
      renderCell: (tx) => (
        <HStack gap={1} align="center">
          <Button
            label={`View details of ${tx.source_table} transfer`}
            variant="ghost"
            size="sm"
            isIconOnly
            href={`/transfers/${tx.id}`}
            tooltip="View details"
            icon={<HiOutlineEye aria-hidden="true" />}
          />
          {tx.status === 'running' || tx.status === 'pending' ? (
            <Button
              label={`Cancel transfer of ${tx.source_table}`}
              variant="ghost"
              size="sm"
              isIconOnly
              onClick={() => setConfirmCancel(tx)}
              tooltip="Cancel"
              icon={<HiOutlineStop aria-hidden="true" />}
            />
          ) : (
            <Button
              label={`Delete transfer of ${tx.source_table}`}
              variant="ghost"
              size="sm"
              isIconOnly
              onClick={() => setConfirmDelete(tx)}
              tooltip="Delete"
              icon={<HiOutlineTrash aria-hidden="true" />}
            />
          )}
        </HStack>
      ),
    },
  ];

  return (
    <VStack gap={4} padding={4}>
      <HStack justify="between" align="start" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={1}>Data transfers</Heading>
          <Text color="secondary">Move data between configured database connections</Text>
        </VStack>
        <Button
          id="btn-new-transfer"
          label="New transfer"
          variant="primary"
          icon={<HiOutlinePlus aria-hidden="true" />}
          onClick={() => {
            setShowWizard(true);
            setWizardStep(1);
          }}
        />
      </HStack>

      {/* Transfer History */}
      <section aria-label="Transfer history">
        <Card>
          <VStack gap={3}>
            <HStack justify="between" align="baseline" gap={2}>
              <Heading level={2}>Transfer history</Heading>
              <Text type="supporting" color="secondary">
                {transfers.length} in this view
              </Text>
            </HStack>

            <TabList
              tabs={statusTabs}
              activeId={statusFilter}
              onChange={setStatusFilter}
              label="Filter transfers by status"
              idPrefix="transfer-status"
            />

            {transfers.length === 0 ? (
              <EmptyState
                icon={HiOutlineSwitchHorizontal}
                title={statusFilter === 'all' ? 'No transfers yet' : `No ${statusFilter} transfers`}
                action={
                  statusFilter !== 'all' ? (
                    <Button
                      label="Show all"
                      variant="secondary"
                      onClick={() => setStatusFilter('all')}
                    />
                  ) : undefined
                }
              >
                {statusFilter === 'all'
                  ? 'Create your first data transfer to move data between databases.'
                  : 'Try another status, or clear the filter.'}
              </EmptyState>
            ) : (
              <VStack gap={3}>
                <Table
                  data={transfers}
                  columns={transferColumns}
                  idKey="id"
                  density="compact"
                  dividers="rows"
                  hasHover
                />
                {hasMore && (
                  <HStack justify="center">
                    <Button
                      label={loadingMore ? 'Loading…' : 'Load more'}
                      variant="secondary"
                      isLoading={loadingMore}
                      onClick={() => loadData({ offset: transfers.length, append: true })}
                    />
                  </HStack>
                )}
              </VStack>
            )}
          </VStack>
        </Card>
      </section>

      {/* Transfer Wizard Modal */}
      {showWizard && (
        <Modal
          title="New transfer"
          maxWidth="600px"
          onClose={requestCloseWizard}
          footer={
            <>
              {wizardStep > 1 && (
                <Button
                  label="Back"
                  variant="secondary"
                  onClick={() => setWizardStep((s) => s - 1)}
                />
              )}
              {wizardStep < 4 ? (
                <Button
                  label="Next"
                  variant="primary"
                  onClick={() => {
                    if (
                      wizardStep === 1 &&
                      (!wizardForm.source_connection_id || !wizardForm.source_table)
                    ) {
                      setWizardErrors(['Please select source connection and table.']);
                      return;
                    }
                    if (wizardStep === 2 && !wizardForm.target_connection_id) {
                      setWizardErrors(['Please select target connection.']);
                      return;
                    }
                    if (wizardStep === 3 && sourceColumns.length > 0) {
                      const included = sourceColumns.filter((c) => columnSelection.include[c.name]);
                      if (included.length === 0) {
                        setWizardErrors(['Select at least one column to transfer.']);
                        return;
                      }
                      const targetNames = included.map(
                        (c) => columnSelection.rename[c.name]?.trim() || c.name,
                      );
                      const invalidName = targetNames.find((name) => !IDENTIFIER_RE.test(name));
                      if (invalidName) {
                        setWizardErrors([
                          `Invalid target column name "${invalidName}". Use letters, numbers, and underscores only.`,
                        ]);
                        return;
                      }
                      if (new Set(targetNames).size !== targetNames.length) {
                        setWizardErrors(['Target column names must be unique.']);
                        return;
                      }
                    }
                    setWizardErrors([]);
                    if (wizardStep === 2 && !wizardForm.target_table) {
                      setWizardForm((prev) => ({ ...prev, target_table: prev.source_table }));
                    }
                    if (wizardStep === 2) {
                      loadColumns();
                    }
                    setWizardStep((s) => s + 1);
                  }}
                />
              ) : (
                <Button
                  id="btn-start-transfer"
                  label="Start Transfer"
                  variant="primary"
                  isLoading={submitting}
                  icon={<HiOutlinePlay aria-hidden="true" />}
                  onClick={handleCreateTransfer}
                />
              )}
            </>
          }
        >
          <VStack gap={4}>
            {wizardErrors.length > 0 && (
              <Banner
                status="error"
                role="alert"
                title={
                  wizardErrors.length === 1
                    ? wizardErrors[0]
                    : 'Please resolve the following issues:'
                }
                collapsible={false}
                container="card"
              >
                {wizardErrors.length > 1 && (
                  <ul className="wizard-error-list">
                    {wizardErrors.map((error) => (
                      <li key={error}>{error}</li>
                    ))}
                  </ul>
                )}
              </Banner>
            )}

            <HStack gap={2} align="center" wrap="wrap">
              {['Source', 'Target', 'Options', 'Review'].map((label, i) => {
                const stepNum = i + 1;
                const isActive = wizardStep === stepNum;
                const isCompleted = wizardStep > stepNum;
                return (
                  <HStack key={label} gap={2} align="center">
                    <Badge
                      variant={isActive ? 'accent' : isCompleted ? 'success' : 'neutral'}
                      label={`${stepNum}. ${label}`}
                    />
                    {i < 3 && (
                      <Text color="secondary" aria-hidden="true">
                        /
                      </Text>
                    )}
                  </HStack>
                );
              })}
            </HStack>

            {/* Step 1: Source */}
            {wizardStep === 1 && (
              <VStack gap={3}>
                <VStack gap={1}>
                  <Text as="label" type="label" htmlFor="wizard-source-connection">
                    Source Connection
                  </Text>
                  <select
                    id="wizard-source-connection"
                    className="app-select"
                    value={wizardForm.source_connection_id}
                    onChange={(e) => {
                      const connId = e.target.value;
                      setWizardForm((prev) => ({
                        ...prev,
                        source_connection_id: connId,
                        source_schema: '',
                        source_table: '',
                      }));
                      setSourceTables([]);
                      if (connId) {
                        loadSchemas(connId, setSourceSchemas);
                        loadTables(connId, '', setSourceTables);
                      } else {
                        setSourceSchemas([]);
                      }
                    }}
                  >
                    <option value="">Select a connection</option>
                    {connections
                      .filter((c) => c.is_active)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.db_type})
                        </option>
                      ))}
                  </select>
                </VStack>
                <VStack gap={1}>
                  <Text as="label" type="label" htmlFor="wizard-source-schema">
                    Source Schema
                  </Text>
                  <select
                    id="wizard-source-schema"
                    className="app-select"
                    value={wizardForm.source_schema}
                    disabled={!wizardForm.source_connection_id}
                    onChange={(e) => {
                      const schema = e.target.value;
                      setWizardForm((prev) => ({
                        ...prev,
                        source_schema: schema,
                        source_table: '',
                      }));
                      loadTables(wizardForm.source_connection_id, schema, setSourceTables);
                    }}
                  >
                    <option value="">Default schema</option>
                    {sourceSchemas.map((schema) => (
                      <option key={schema.name} value={schema.name}>
                        {schema.name} ({schema.table_count})
                      </option>
                    ))}
                  </select>
                </VStack>
                <VStack gap={1}>
                  <Text as="label" type="label" htmlFor="wizard-source-table">
                    Source Table
                  </Text>
                  <select
                    id="wizard-source-table"
                    className="app-select"
                    value={wizardForm.source_table}
                    disabled={tablesLoading || sourceTables.length === 0}
                    onChange={(e) =>
                      setWizardForm((prev) => ({ ...prev, source_table: e.target.value }))
                    }
                  >
                    <option value="">
                      {tablesLoading
                        ? 'Loading tables…'
                        : sourceTables.length === 0
                          ? 'Select a schema first'
                          : 'Select a table'}
                    </option>
                    {sourceTables.map((t) => (
                      <option key={`${t.schema_name}.${t.name}`} value={t.name}>
                        {t.name}
                        {t.type === 'view' ? ' (view)' : ''}
                      </option>
                    ))}
                  </select>
                </VStack>
              </VStack>
            )}

            {/* Step 2: Target */}
            {wizardStep === 2 && (
              <VStack gap={3}>
                <VStack gap={1}>
                  <Text as="label" type="label" htmlFor="wizard-target-connection">
                    Target Connection
                  </Text>
                  <select
                    id="wizard-target-connection"
                    className="app-select"
                    value={wizardForm.target_connection_id}
                    onChange={(e) => {
                      const connId = e.target.value;
                      setWizardForm((prev) => ({
                        ...prev,
                        target_connection_id: connId,
                        target_schema: '',
                      }));
                      loadSchemas(connId, setTargetSchemas);
                    }}
                  >
                    <option value="">Select a connection</option>
                    {connections
                      .filter((c) => c.is_active)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.db_type})
                        </option>
                      ))}
                  </select>
                </VStack>
                <VStack gap={1}>
                  <Text as="label" type="label" htmlFor="wizard-target-schema">
                    Target Schema
                  </Text>
                  <select
                    id="wizard-target-schema"
                    className="app-select"
                    value={wizardForm.target_schema}
                    disabled={!wizardForm.target_connection_id}
                    onChange={(e) =>
                      setWizardForm((prev) => ({ ...prev, target_schema: e.target.value }))
                    }
                  >
                    <option value="">Default schema</option>
                    {targetSchemas.map((schema) => (
                      <option key={schema.name} value={schema.name}>
                        {schema.name}
                      </option>
                    ))}
                  </select>
                </VStack>
                <TextInput
                  id="wizard-target-table"
                  label="Target Table Name"
                  value={wizardForm.target_table}
                  placeholder={wizardForm.source_table || 'Enter table name'}
                  autoComplete="off"
                  hasSpellCheck={false}
                  width="100%"
                  description="Leave empty to use the same name as source. If the table already exists, its rows are replaced atomically upon completion; otherwise it will be created."
                  onChange={(val) => setWizardForm((prev) => ({ ...prev, target_table: val }))}
                />
              </VStack>
            )}

            {/* Step 3: Options */}
            {wizardStep === 3 && (
              <VStack gap={3}>
                <TextInput
                  id="wizard-filter"
                  label="Filter (optional SQL WHERE clause)"
                  value={wizardForm.filter_query}
                  placeholder="status = 'active' AND created_at > '2024-01-01'…"
                  hasSpellCheck={false}
                  autoComplete="off"
                  width="100%"
                  description="Plain column comparisons only. The server validates the clause before it runs."
                  onChange={(val) => setWizardForm((prev) => ({ ...prev, filter_query: val }))}
                />
                <CheckboxInput
                  label="Auto-create target table if it doesn't exist"
                  value={wizardForm.create_target_table}
                  onChange={(checked) =>
                    setWizardForm((prev) => ({ ...prev, create_target_table: checked }))
                  }
                />

                <VStack gap={2}>
                  <Text type="label">Columns</Text>
                  <Text type="supporting" color="secondary">
                    Untick columns to skip them; type a new name to rename them in the target table.
                  </Text>
                  {columnsLoading ? (
                    <HStack justify="center" padding={4} role="status">
                      <div className="spinner" aria-hidden="true" />
                      <Text color="secondary">Loading columns…</Text>
                    </HStack>
                  ) : sourceColumns.length === 0 ? (
                    <Text type="supporting" color="secondary">
                      Columns unavailable — all source columns will be transferred.
                    </Text>
                  ) : (
                    <VStack gap={2} className="column-mapping-list">
                      {sourceColumns.map((col) => (
                        <HStack key={col.name} gap={3} align="center" justify="between">
                          <HStack gap={2} align="center">
                            <CheckboxInput
                              label={col.name}
                              value={columnSelection.include[col.name] ?? true}
                              onChange={(checked) =>
                                setColumnSelection((prev) => ({
                                  ...prev,
                                  include: { ...prev.include, [col.name]: checked },
                                }))
                              }
                            />
                            <Text type="supporting" color="secondary">
                              {col.type}
                            </Text>
                          </HStack>
                          <TextInput
                            label={`Target name for ${col.name}`}
                            isLabelHidden
                            size="sm"
                            placeholder="same name"
                            autoComplete="off"
                            hasSpellCheck={false}
                            width={180}
                            value={columnSelection.rename[col.name] || ''}
                            isDisabled={!columnSelection.include[col.name]}
                            onChange={(val) =>
                              setColumnSelection((prev) => ({
                                ...prev,
                                rename: { ...prev.rename, [col.name]: val },
                              }))
                            }
                          />
                        </HStack>
                      ))}
                    </VStack>
                  )}
                </VStack>
              </VStack>
            )}

            {/* Step 4: Review */}
            {wizardStep === 4 && (
              <Card variant="muted">
                <VStack gap={3}>
                  <Grid columns={{ minWidth: 160, max: 3 }} gap={3} align="center">
                    <VStack gap={0.5}>
                      <Text type="label" color="secondary">
                        Source
                      </Text>
                      <Text weight="semibold">
                        {connections.find((c) => c.id === wizardForm.source_connection_id)?.name ||
                          '–'}
                      </Text>
                      <Text type="code" size="sm" color="secondary">
                        {wizardForm.source_table}
                      </Text>
                    </VStack>
                    <HStack justify="center">
                      <HiOutlineArrowRight aria-hidden="true" />
                    </HStack>
                    <VStack gap={0.5}>
                      <Text type="label" color="secondary">
                        Target
                      </Text>
                      <Text weight="semibold">
                        {connections.find((c) => c.id === wizardForm.target_connection_id)?.name ||
                          '–'}
                      </Text>
                      <Text type="code" size="sm" color="secondary">
                        {wizardForm.target_table || wizardForm.source_table}
                      </Text>
                    </VStack>
                  </Grid>

                  {wizardForm.filter_query && (
                    <VStack gap={0.5}>
                      <Text type="label" color="secondary">
                        Filter
                      </Text>
                      <Text type="code" size="sm">
                        {wizardForm.filter_query}
                      </Text>
                    </VStack>
                  )}

                  <Banner
                    status="info"
                    title="Rows are staged first and published atomically. If the target table already exists, its existing rows will be replaced."
                    collapsible={false}
                    container="card"
                  />

                  {(() => {
                    const mappings = buildColumnMappings();
                    if (!mappings) return null;
                    const renamed = Object.entries(mappings).filter(([from, to]) => from !== to);
                    const skipped = sourceColumns.length - Object.keys(mappings).length;
                    return (
                      <VStack gap={0.5}>
                        <Text type="label" color="secondary">
                          Columns
                        </Text>
                        <Text type="code" size="sm">
                          {Object.keys(mappings).length} of {sourceColumns.length} transferred
                          {renamed.length > 0 &&
                            ` · renamed: ${renamed
                              .map(([from, to]) => `${from} → ${to}`)
                              .join(', ')}`}
                          {skipped > 0 && ` · skipped: ${skipped}`}
                        </Text>
                      </VStack>
                    );
                  })()}
                </VStack>
              </Card>
            )}
          </VStack>
        </Modal>
      )}

      {/* Cancel Confirmation Modal */}
      {confirmCancel && (
        <Modal
          title="Cancel transfer"
          maxWidth="440px"
          onClose={() => setConfirmCancel(null)}
          footer={
            <>
              <Button
                label="Keep running"
                variant="secondary"
                onClick={() => setConfirmCancel(null)}
              />
              <Button
                id="btn-confirm-cancel"
                label="Cancel transfer"
                variant="destructive"
                onClick={() => cancelTransfer(confirmCancel.id)}
              />
            </>
          }
        >
          <VStack gap={2}>
            <Text>
              Cancel the transfer of <Text type="code">{confirmCancel.source_table}</Text> to{' '}
              <Text type="code">{confirmCancel.target_table}</Text>?
            </Text>
            <Text type="supporting" color="secondary">
              Rows already staged are discarded. The target table is left untouched.
            </Text>
          </VStack>
        </Modal>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <Modal
          title="Delete transfer"
          maxWidth="440px"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <Button label="Keep" variant="secondary" onClick={() => setConfirmDelete(null)} />
              <Button
                label="Delete transfer"
                variant="destructive"
                onClick={() => deleteTransfer(confirmDelete.id)}
              />
            </>
          }
        >
          <VStack gap={2}>
            <Text>
              Delete transfer record for <Text type="code">{confirmDelete.source_table}</Text> to{' '}
              <Text type="code">{confirmDelete.target_table}</Text>?
            </Text>
            <Text type="supporting" color="secondary">
              Its execution history and logs will be permanently removed.
            </Text>
          </VStack>
        </Modal>
      )}

      {/* Discard unsaved wizard confirmation */}
      {confirmDiscard && (
        <Modal
          title="Discard this transfer?"
          maxWidth="440px"
          onClose={() => setConfirmDiscard(false)}
          footer={
            <>
              <Button
                label="Keep editing"
                variant="secondary"
                onClick={() => setConfirmDiscard(false)}
              />
              <Button label="Discard" variant="destructive" onClick={closeWizard} />
            </>
          }
        >
          <Text type="supporting" color="secondary">
            Your selections will be lost.
          </Text>
        </Modal>
      )}
    </VStack>
  );
}

export default Transfers;
