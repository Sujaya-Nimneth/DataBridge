/**
 * Data explorer - schema tree, column inspector, and data preview
 */

import { useState, useEffect, useRef, useMemo } from 'react';
import { connectionsAPI, discoveryAPI } from '../api/client';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { TabList } from '../components/Tabs';
import { EmptyState, InlineError } from '../components/States';
import { formatNumber } from '../utils/format';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import toast from 'react-hot-toast';
import {
  HiOutlineChevronRight,
  HiOutlineChevronDown,
  HiOutlineDatabase,
  HiOutlineTable,
  HiOutlineKey,
  HiOutlineEye,
  HiOutlineSearch,
} from 'react-icons/hi';

const columnTableDefs = [
  {
    key: 'name',
    header: 'Column',
    width: proportional(2, { minWidth: 140 }),
    renderCell: (col) => <Text weight="semibold">{col.name}</Text>,
  },
  {
    key: 'type',
    header: 'Type',
    width: proportional(2, { minWidth: 130 }),
    renderCell: (col) => <Text type="code">{col.type}</Text>,
  },
  {
    key: 'nullable',
    header: 'Nullable',
    width: pixel(96),
    renderCell: (col) =>
      col.nullable ? <Text color="secondary">Yes</Text> : <Badge variant="warning" label="No" />,
  },
  {
    key: 'keys',
    header: 'Key',
    width: pixel(110),
    renderCell: (col) => (
      <HStack gap={1}>
        {col.is_primary_key && (
          <Badge variant="warning" label="PK" icon={<HiOutlineKey aria-hidden="true" />} />
        )}
        {col.is_foreign_key && <Badge variant="info" label="FK" />}
      </HStack>
    ),
  },
  {
    key: 'default',
    header: 'Default',
    width: proportional(2, { minWidth: 120 }),
    renderCell: (col) => (
      <Text type="code" color="secondary" maxLines={1}>
        {col.default || '–'}
      </Text>
    ),
  },
];

function formatPreviewCell(cell) {
  if (cell === null || cell === undefined) return <Text color="secondary">null</Text>;
  if (typeof cell === 'boolean') return cell ? 'true' : 'false';
  if (typeof cell === 'object') return JSON.stringify(cell);
  return String(cell);
}

function Explorer() {
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [treeData, setTreeData] = useState({});
  const [loadingNodes, setLoadingNodes] = useState({});
  const [nodeErrors, setNodeErrors] = useState({});
  const [expanded, setExpanded] = useState({});
  const [selectedTable, setSelectedTable] = useState(null);
  const [columns, setColumns] = useState([]);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [filterInput, setFilterInput] = useState('');
  const [appliedFilter, setAppliedFilter] = useState('');
  const [activeTab, setActiveTab] = useState('columns');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const restoredRef = useRef(false);
  const columnsControllerRef = useRef(null);
  const previewControllerRef = useRef(null);

  useEffect(() => {
    loadConnections();
    return () => {
      columnsControllerRef.current?.abort();
      previewControllerRef.current?.abort();
    };
  }, []);

  // Restore a deep-linked table selection once the connection list is ready.
  useEffect(() => {
    if (loading || restoredRef.current || connections.length === 0) return;
    const connId = searchParams.get('conn');
    const schema = searchParams.get('schema') || '';
    const table = searchParams.get('table');
    if (!connId || !table) return;
    const conn = connections.find((c) => c.id === connId);
    if (!conn) return;
    restoredRef.current = true;

    let cancelled = false;
    const restore = async () => {
      try {
        const [schemasRes, tablesRes] = await Promise.all([
          discoveryAPI.getSchemas(connId),
          discoveryAPI.getTables(connId, schema || undefined),
        ]);
        if (cancelled) return;
        setTreeData((prev) => ({
          ...prev,
          [`schemas-${connId}`]: schemasRes.data,
          [`tables-${connId}-${schema}`]: tablesRes.data,
        }));
        setExpanded((prev) => ({
          ...prev,
          [`conn-${connId}`]: true,
          [`schema-${connId}-${schema}`]: true,
        }));
        await selectTable(connId, schema, table, conn.name, true);
        if (!cancelled && searchParams.get('tab') === 'preview') {
          try {
            const previewRes = await discoveryAPI.previewData(connId, table, {
              schema,
              page: 1,
              page_size: 50,
            });
            if (!cancelled) setPreview(previewRes.data);
          } catch {
            if (!cancelled) toast.error('Failed to load data preview');
          }
        }
      } catch {
        if (!cancelled) toast.error("Couldn't restore the selected table");
      }
    };
    restore();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, connections]);

  const loadConnections = async () => {
    setLoadFailed(false);
    setLoading(true);
    try {
      const res = await connectionsAPI.list();
      // Deactivated connections cannot be used for discovery.
      setConnections(res.data.filter((c) => c.is_active));
    } catch {
      setLoadFailed(true);
      toast.error('Failed to load connections');
    } finally {
      setLoading(false);
    }
  };

  const toggleNode = async (key, type, data) => {
    const newExpanded = { ...expanded };
    if (newExpanded[key]) {
      delete newExpanded[key];
      setExpanded(newExpanded);
      return;
    }
    newExpanded[key] = true;
    setExpanded(newExpanded);

    if (type === 'connection') {
      setLoadingNodes((prev) => ({ ...prev, [key]: true }));
      setNodeErrors((prev) => ({ ...prev, [key]: null }));
      try {
        const res = await discoveryAPI.getSchemas(data.id);
        setTreeData((prev) => ({ ...prev, [`schemas-${data.id}`]: res.data }));
      } catch (err) {
        const msg = err.response?.data?.message || 'Failed to load schemas';
        setNodeErrors((prev) => ({ ...prev, [key]: msg }));
        toast.error(msg);
      } finally {
        setLoadingNodes((prev) => ({ ...prev, [key]: false }));
      }
    } else if (type === 'schema') {
      setLoadingNodes((prev) => ({ ...prev, [key]: true }));
      setNodeErrors((prev) => ({ ...prev, [key]: null }));
      try {
        const res = await discoveryAPI.getTables(data.connId, data.schema);
        setTreeData((prev) => ({ ...prev, [`tables-${data.connId}-${data.schema}`]: res.data }));
      } catch (err) {
        const msg = err.response?.data?.message || 'Failed to load tables';
        setNodeErrors((prev) => ({ ...prev, [key]: msg }));
        toast.error(msg);
      } finally {
        setLoadingNodes((prev) => ({ ...prev, [key]: false }));
      }
    }
  };

  const setTab = (tab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    if (tab === 'columns') next.delete('tab');
    else next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const selectTable = async (connId, schema, tableName, connName, keepTab = false) => {
    columnsControllerRef.current?.abort();
    previewControllerRef.current?.abort();
    const controller = new AbortController();
    columnsControllerRef.current = controller;

    setSelectedTable({ connId, schema, tableName, connName });
    setColumns([]);
    setPreview(null);
    setPreviewError(null);
    setPreviewPage(1);
    setFilterInput('');
    setAppliedFilter('');
    const next = new URLSearchParams({ conn: connId, schema: schema || '', table: tableName });
    if (keepTab && searchParams.get('tab') === 'preview') next.set('tab', 'preview');
    setSearchParams(next, { replace: true });
    setActiveTab(keepTab && searchParams.get('tab') === 'preview' ? 'preview' : 'columns');

    try {
      const res = await discoveryAPI.getColumns(connId, tableName, schema, controller.signal);
      setColumns(res.data);
    } catch (err) {
      if (err.name === 'CanceledError' || err.name === 'AbortError') return;
      setColumns([]);
      toast.error(err.response?.data?.message || 'Failed to load columns');
    }
  };

  const loadPreview = async (page = 1, filterQuery = appliedFilter) => {
    if (!selectedTable) return;
    previewControllerRef.current?.abort();
    const controller = new AbortController();
    previewControllerRef.current = controller;

    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewPage(page);
    setTab('preview');
    try {
      const params = {
        schema: selectedTable.schema,
        page,
        page_size: 50,
      };
      if (filterQuery && filterQuery.trim()) {
        params.filter_query = filterQuery.trim();
      }
      const res = await discoveryAPI.previewData(
        selectedTable.connId,
        selectedTable.tableName,
        params,
        controller.signal,
      );
      setPreview(res.data);
    } catch (err) {
      if (err.name === 'CanceledError' || err.name === 'AbortError') return;
      const msg = err.response?.data?.message || 'Failed to load data preview';
      setPreviewError(msg);
      toast.error(msg);
    } finally {
      if (previewControllerRef.current === controller) {
        setPreviewLoading(false);
      }
    }
  };

  const previewColumns = useMemo(() => {
    if (!preview?.columns) return [];
    return preview.columns.map((col, idx) => ({
      key: `col-${idx}`,
      header: col,
      width: proportional(1, { minWidth: 120 }),
      renderCell: (row) => formatPreviewCell(row.cells[idx]),
    }));
  }, [preview?.columns]);

  const previewRows = useMemo(() => {
    if (!preview?.rows) return [];
    return preview.rows.map((cells, idx) => ({ id: `${previewPage}-${idx}`, cells }));
  }, [preview?.rows, previewPage]);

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
      <VStack gap={1}>
        <Heading level={1}>Data Explorer</Heading>
        <Text color="secondary">Browse database structures and preview data</Text>
      </VStack>

      {loadFailed ? (
        <Card>
          <EmptyState
            icon={HiOutlineDatabase}
            title="Could not load connections"
            action={<Button label="Retry" variant="primary" onClick={loadConnections} />}
          >
            The server did not respond. Check that the API is running.
          </EmptyState>
        </Card>
      ) : connections.length === 0 ? (
        <Card>
          <EmptyState
            icon={HiOutlineSearch}
            title="No connections available"
            action={<Button label="Add a connection" variant="primary" href="/connections" />}
          >
            Add a database connection first to start exploring data.
          </EmptyState>
        </Card>
      ) : (
        <div className="explorer-layout">
          {/* Tree Sidebar */}
          <Card padding={3}>
            <VStack gap={2}>
              <Heading level={2} size="sm">
                Database objects
              </Heading>
              <div className="tree-view" role="tree" aria-label="Database objects">
                {connections.map((conn) => {
                  const connKey = `conn-${conn.id}`;
                  const isExpanded = expanded[connKey];
                  const schemas = treeData[`schemas-${conn.id}`] || [];

                  return (
                    <div
                      key={conn.id}
                      className="tree-node"
                      role="treeitem"
                      aria-expanded={!!isExpanded}
                    >
                      <button
                        type="button"
                        className="tree-node-button"
                        onClick={() => toggleNode(connKey, 'connection', conn)}
                      >
                        <span className="tree-node-icon">
                          {isExpanded ? <HiOutlineChevronDown /> : <HiOutlineChevronRight />}
                        </span>
                        <span className="tree-node-icon" aria-hidden="true">
                          <HiOutlineDatabase />
                        </span>
                        <span className="tree-node-label">{conn.name}</span>
                      </button>

                      {isExpanded && (
                        <div className="tree-children">
                          {schemas.map((schema) => {
                            const schemaKey = `schema-${conn.id}-${schema.name}`;
                            const isSchemaExpanded = expanded[schemaKey];
                            const tables = treeData[`tables-${conn.id}-${schema.name}`] || [];

                            return (
                              <div
                                key={schema.name}
                                className="tree-node"
                                role="treeitem"
                                aria-expanded={!!isSchemaExpanded}
                              >
                                <button
                                  type="button"
                                  className="tree-node-button"
                                  onClick={() =>
                                    toggleNode(schemaKey, 'schema', {
                                      connId: conn.id,
                                      schema: schema.name,
                                    })
                                  }
                                >
                                  <span className="tree-node-icon">
                                    {isSchemaExpanded ? (
                                      <HiOutlineChevronDown />
                                    ) : (
                                      <HiOutlineChevronRight />
                                    )}
                                  </span>
                                  <span className="tree-node-label">
                                    {schema.name}{' '}
                                    <span className="text-muted text-xs">
                                      ({schema.table_count})
                                    </span>
                                  </span>
                                </button>

                                {isSchemaExpanded && (
                                  <div className="tree-children">
                                    {tables.map((table) => {
                                      const isSelected =
                                        selectedTable?.connId === conn.id &&
                                        selectedTable?.schema === schema.name &&
                                        selectedTable?.tableName === table.name;

                                      return (
                                        <div key={table.name} className="tree-node">
                                          <button
                                            type="button"
                                            className={`tree-node-button ${isSelected ? 'selected' : ''}`}
                                            aria-current={isSelected ? 'true' : undefined}
                                            onClick={() =>
                                              selectTable(
                                                conn.id,
                                                schema.name,
                                                table.name,
                                                conn.name,
                                              )
                                            }
                                          >
                                            <span
                                              className="tree-node-icon"
                                              style={{
                                                color:
                                                  table.type === 'view'
                                                    ? 'var(--color-info)'
                                                    : 'var(--color-text-tertiary)',
                                              }}
                                            >
                                              {table.type === 'view' ? (
                                                <HiOutlineEye />
                                              ) : (
                                                <HiOutlineTable />
                                              )}
                                            </span>
                                            <span className="tree-node-label">{table.name}</span>
                                          </button>
                                        </div>
                                      );
                                    })}
                                    {loadingNodes[schemaKey] ? (
                                      <div
                                        className="text-muted text-sm"
                                        style={{ padding: '8px 32px' }}
                                      >
                                        Loading tables…
                                      </div>
                                    ) : nodeErrors[schemaKey] ? (
                                      <div
                                        className="form-error text-sm"
                                        style={{ padding: '8px 32px' }}
                                      >
                                        {nodeErrors[schemaKey]}
                                      </div>
                                    ) : (
                                      tables.length === 0 && (
                                        <div
                                          className="text-muted text-sm"
                                          style={{ padding: '8px 32px' }}
                                        >
                                          No tables found
                                        </div>
                                      )
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          {loadingNodes[connKey] ? (
                            <div className="text-muted text-sm" style={{ padding: '8px 24px' }}>
                              Loading schemas…
                            </div>
                          ) : nodeErrors[connKey] ? (
                            <div className="form-error text-sm" style={{ padding: '8px 24px' }}>
                              {nodeErrors[connKey]}
                            </div>
                          ) : (
                            schemas.length === 0 && (
                              <div className="text-muted text-sm" style={{ padding: '8px 24px' }}>
                                No schemas found
                              </div>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </VStack>
          </Card>

          {/* Main Content */}
          <div className="explorer-main">
            {selectedTable ? (
              <Card>
                <VStack gap={4}>
                  <HStack justify="between" align="center" wrap="wrap" gap={3}>
                    <VStack gap={0.5}>
                      <Heading level={2}>
                        {selectedTable.connName} / {selectedTable.schema} /{' '}
                        {selectedTable.tableName}
                      </Heading>
                      <Text type="supporting" color="secondary">
                        {columns.length} columns
                      </Text>
                    </VStack>
                    <Button
                      label="Transfer this table"
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        navigate('/transfers', { state: { sourceTable: selectedTable } })
                      }
                    />
                  </HStack>

                  <TabList
                    tabs={[
                      { id: 'columns', label: 'Columns' },
                      { id: 'preview', label: 'Data preview' },
                    ]}
                    activeId={activeTab}
                    onChange={(id) =>
                      id === 'preview' ? loadPreview(1, appliedFilter) : setTab('columns')
                    }
                    label="Table views"
                    idPrefix="explorer"
                  />

                  {activeTab === 'columns' && (
                    <div
                      role="tabpanel"
                      id="explorer-panel-columns"
                      aria-labelledby="explorer-columns"
                    >
                      <Table
                        data={columns}
                        columns={columnTableDefs}
                        idKey="name"
                        density="compact"
                        dividers="rows"
                        hasHover
                      />
                    </div>
                  )}

                  {activeTab === 'preview' && (
                    <VStack
                      gap={3}
                      role="tabpanel"
                      id="explorer-panel-preview"
                      aria-labelledby="explorer-preview"
                    >
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          setAppliedFilter(filterInput);
                          loadPreview(1, filterInput);
                        }}
                      >
                        <HStack gap={2} align="center" wrap="wrap">
                          <TextInput
                            id="input-preview-filter"
                            label="Filter WHERE clause"
                            isLabelHidden
                            placeholder="Optional WHERE filter, e.g. status = 'active'"
                            hasSpellCheck={false}
                            autoComplete="off"
                            width={340}
                            value={filterInput}
                            onChange={(val) => setFilterInput(val)}
                          />
                          <Button label="Apply" variant="secondary" size="sm" type="submit" />
                          {(filterInput || appliedFilter) && (
                            <Button
                              label="Clear"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setFilterInput('');
                                setAppliedFilter('');
                                loadPreview(1, '');
                              }}
                            />
                          )}
                        </HStack>
                      </form>

                      {previewError && (
                        <InlineError
                          message={previewError}
                          onRetry={() => loadPreview(previewPage, appliedFilter)}
                        />
                      )}

                      {previewLoading ? (
                        <HStack justify="center" padding={6} role="status">
                          <div className="spinner spinner-lg" aria-hidden="true" />
                          <Text color="secondary">Loading preview…</Text>
                        </HStack>
                      ) : preview ? (
                        <VStack gap={3}>
                          <HStack justify="between" align="center" wrap="wrap" gap={3}>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              Showing {preview.rows.length} of {formatNumber(preview.total_rows)}{' '}
                              rows (page {preview.page})
                            </Text>
                            <HStack gap={2}>
                              <Button
                                label="Previous"
                                variant="secondary"
                                size="sm"
                                isDisabled={preview.page <= 1 || previewLoading}
                                onClick={() => loadPreview(preview.page - 1, appliedFilter)}
                              />
                              <Button
                                label="Next"
                                variant="secondary"
                                size="sm"
                                isDisabled={!preview.has_more || previewLoading}
                                onClick={() => loadPreview(preview.page + 1, appliedFilter)}
                              />
                            </HStack>
                          </HStack>
                          <Table
                            data={previewRows}
                            columns={previewColumns}
                            idKey="id"
                            density="compact"
                            dividers="rows"
                            hasHover
                          />
                        </VStack>
                      ) : null}
                    </VStack>
                  )}
                </VStack>
              </Card>
            ) : (
              <Card>
                <EmptyState icon={HiOutlineSearch} title="Select a table">
                  Expand a connection in the tree to browse schemas, tables, and columns.
                </EmptyState>
              </Card>
            )}
          </div>
        </div>
      )}
    </VStack>
  );
}

export default Explorer;
