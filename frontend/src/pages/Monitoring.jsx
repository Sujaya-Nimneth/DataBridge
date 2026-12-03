/**
 * System monitoring, metrics, and audit activity log
 */

import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { monitoringAPI } from '../api/client';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import { Freshness, SkeletonBlock, SkeletonRows, EmptyState } from '../components/States';
import { TabList } from '../components/Tabs';
import { StatusBadge } from '../components/StatusBadge';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { HiOutlineDatabase, HiOutlineClipboardList } from 'react-icons/hi';
import { formatCalendarDate, formatDateTime, formatNumber } from '../utils/format';

const connectionColumns = [
  {
    key: 'name',
    header: 'Connection',
    width: proportional(2, { minWidth: 160 }),
    renderCell: (conn) => <Text weight="semibold">{conn.name}</Text>,
  },
  {
    key: 'db_type',
    header: 'Type',
    width: pixel(110),
    renderCell: (conn) => <Badge variant="info" label={conn.db_type} />,
  },
  {
    key: 'status',
    header: 'Status',
    width: pixel(110),
    renderCell: (conn) => <StatusBadge status={conn.status} />,
  },
  {
    key: 'last_tested_at',
    header: 'Last tested',
    width: pixel(170),
    renderCell: (conn) => <Text color="secondary">{formatDateTime(conn.last_tested_at)}</Text>,
  },
  {
    key: 'message',
    header: 'Message',
    width: proportional(3, { minWidth: 200 }),
    renderCell: (conn) => (
      <Text color="secondary" maxLines={1}>
        {conn.message || '–'}
      </Text>
    ),
  },
];

const activityColumns = [
  {
    key: 'description',
    header: 'Event',
    width: proportional(3, { minWidth: 220 }),
    renderCell: (item) => <Link to={`/transfers/${item.id}`}>{item.description}</Link>,
  },
  {
    key: 'status',
    header: 'Status',
    width: pixel(110),
    renderCell: (item) => <StatusBadge status={item.status} />,
  },
  {
    key: 'rows',
    header: 'Rows',
    width: pixel(110),
    align: 'end',
    renderCell: (item) => <Text hasTabularNumbers>{formatNumber(item.rows)}</Text>,
  },
  {
    key: 'timestamp',
    header: 'Time',
    width: pixel(180),
    renderCell: (item) => <Text color="secondary">{formatDateTime(item.timestamp)}</Text>,
  },
];

function Monitoring() {
  const [stats, setStats] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [connStatuses, setConnStatuses] = useState([]);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('view') || 'overview';
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const setTab = (id) => {
    setSearchParams(id === 'overview' ? {} : { view: id }, { replace: true });
  };

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setLoadError(false);
    try {
      const [statsRes, metricsRes, connRes, activityRes] = await Promise.all([
        monitoringAPI.getDashboard(),
        monitoringAPI.getMetrics(),
        monitoringAPI.getConnectionStatuses(),
        monitoringAPI.getActivity(50),
      ]);
      setStats(statsRes.data);
      setMetrics(metricsRes.data);
      setConnStatuses(connRes.data);
      setActivity(activityRes.data);
      setUpdatedAt(new Date());
    } catch {
      setLoadError(true);
      toast.error("Couldn't load monitoring data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (loading) {
    return (
      <VStack gap={4} padding={4}>
        <VStack gap={1}>
          <Heading level={1}>Monitoring</Heading>
          <Text color="secondary">Platform health, metrics, and activity tracking</Text>
        </VStack>
        <Grid columns={{ minWidth: 180, max: 4 }} gap={3} aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Card key={i} padding={3}>
              <VStack gap={2}>
                <SkeletonBlock width="70%" height={12} />
                <SkeletonBlock width="45%" height={26} />
              </VStack>
            </Card>
          ))}
        </Grid>
        <Card>
          <SkeletonRows rows={5} />
        </Card>
      </VStack>
    );
  }

  const maxDailyCount = metrics?.daily_transfers
    ? Math.max(...metrics.daily_transfers.map((d) => d.count), 1)
    : 1;

  const statusTotal = metrics?.status_counts
    ? Object.values(metrics.status_counts).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <VStack gap={4} padding={4}>
      <HStack justify="between" align="start" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={1}>Monitoring</Heading>
          <Text color="secondary">Platform health, metrics, and activity tracking</Text>
        </VStack>
        <HStack gap={3} align="center" wrap="wrap">
          <Freshness
            updatedAt={updatedAt}
            onRefresh={() => loadAll(true)}
            loading={loading || refreshing}
            stale={loadError}
          />
          {isAdmin && <Button label="Users" variant="secondary" href="/admin/users" />}
        </HStack>
      </HStack>

      <TabList
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'connections', label: 'Connections' },
          { id: 'activity', label: 'Activity log' },
        ]}
        activeId={activeTab}
        onChange={setTab}
        label="Monitoring sections"
        idPrefix="monitoring"
      />

      <section
        role="tabpanel"
        id={`monitoring-panel-${activeTab}`}
        aria-labelledby={`monitoring-${activeTab}`}
      >
        {activeTab === 'overview' && (
          <VStack gap={4}>
            <Grid columns={{ minWidth: 180, max: 4 }} gap={3}>
              <Card padding={3}>
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">
                    Total transfers
                  </Text>
                  <Text type="display-3" weight="bold" hasTabularNumbers>
                    {formatNumber(stats?.total_transfers ?? 0)}
                  </Text>
                </VStack>
              </Card>
              <Card padding={3}>
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">
                    Finished successfully
                  </Text>
                  <HStack gap={1} align="baseline">
                    <Text type="display-3" weight="bold" hasTabularNumbers>
                      {formatNumber(stats?.success_rate ?? 0)}
                    </Text>
                    <Text type="supporting" color="secondary">
                      %
                    </Text>
                  </HStack>
                </VStack>
              </Card>
              <Card padding={3}>
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">
                    Average duration
                  </Text>
                  <Text type="display-3" weight="bold" hasTabularNumbers>
                    {metrics?.average_duration_seconds != null
                      ? `${Math.round(metrics.average_duration_seconds)}s`
                      : '–'}
                  </Text>
                </VStack>
              </Card>
              <Card padding={3}>
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">
                    Rows moved
                  </Text>
                  <Text type="display-3" weight="bold" hasTabularNumbers>
                    {formatNumber(stats?.total_rows_transferred ?? 0)}
                  </Text>
                </VStack>
              </Card>
            </Grid>

            <Grid columns={{ minWidth: 320, max: 2 }} gap={4}>
              <section aria-labelledby="distribution-title">
                <Card>
                  <VStack gap={3}>
                    <HStack justify="between" align="baseline" gap={2}>
                      <Heading level={2} id="distribution-title">
                        Transfer status
                      </Heading>
                      <Text type="supporting" color="secondary">
                        All time
                      </Text>
                    </HStack>
                    {metrics?.status_counts && Object.keys(metrics.status_counts).length > 0 ? (
                      <VStack gap={3}>
                        {Object.entries(metrics.status_counts).map(([status, count]) => {
                          const pct = statusTotal > 0 ? Math.round((count / statusTotal) * 100) : 0;
                          return (
                            <VStack key={status} gap={1}>
                              <HStack justify="between" align="center">
                                <StatusBadge status={status} />
                                <Text type="supporting" color="secondary" hasTabularNumbers>
                                  {count} ({pct}%)
                                </Text>
                              </HStack>
                              <ProgressBar
                                label={`${status} share`}
                                value={count}
                                max={Math.max(statusTotal, 1)}
                                isLabelHidden
                                variant={
                                  status === 'completed'
                                    ? 'success'
                                    : status === 'failed'
                                      ? 'error'
                                      : status === 'pending'
                                        ? 'warning'
                                        : 'accent'
                                }
                              />
                            </VStack>
                          );
                        })}
                      </VStack>
                    ) : (
                      <Text type="supporting" color="secondary">
                        No transfers in this range.
                      </Text>
                    )}
                  </VStack>
                </Card>
              </section>

              <section aria-labelledby="daily-title">
                <Card>
                  <VStack gap={3}>
                    <HStack justify="between" align="baseline" gap={2}>
                      <Heading level={2} id="daily-title">
                        Transfers per day
                      </Heading>
                      <Text type="supporting" color="secondary">
                        Last 7 days · peak {maxDailyCount}
                      </Text>
                    </HStack>
                    <div
                      className="bar-chart"
                      role="img"
                      aria-label={`Transfers per day over the last 7 days. Peak ${maxDailyCount}.`}
                    >
                      {metrics?.daily_transfers?.map((day) => {
                        const heightPct =
                          maxDailyCount > 0 ? Math.max((day.count / maxDailyCount) * 100, 3) : 3;
                        const { weekday: label, full } = formatCalendarDate(day.date);
                        return (
                          <div key={day.date} className="bar-chart-column">
                            <span className="bar-chart-value">{day.count}</span>
                            <div className="bar-chart-track">
                              <div
                                className="bar-chart-bar"
                                style={{ height: `${heightPct}%` }}
                                title={`${full}: ${day.count} transfer${day.count === 1 ? '' : 's'}`}
                              />
                            </div>
                            <span className="bar-chart-label">{label}</span>
                          </div>
                        );
                      })}
                    </div>
                    <Text type="supporting" color="secondary">
                      Counts are labelled on each bar; the tallest is {maxDailyCount}.
                    </Text>
                  </VStack>
                </Card>
              </section>
            </Grid>
          </VStack>
        )}

        {activeTab === 'connections' && (
          <Card padding={0}>
            {connStatuses.length === 0 ? (
              <EmptyState icon={HiOutlineDatabase} title="No connections configured" />
            ) : (
              <Table
                data={connStatuses}
                columns={connectionColumns}
                idKey="id"
                density="compact"
                dividers="rows"
                hasHover
              />
            )}
          </Card>
        )}

        {activeTab === 'activity' && (
          <Card padding={0}>
            {activity.length === 0 ? (
              <EmptyState icon={HiOutlineClipboardList} title="No activity recorded" />
            ) : (
              <Table
                data={activity}
                columns={activityColumns}
                idKey="id"
                density="compact"
                dividers="rows"
                hasHover
              />
            )}
          </Card>
        )}
      </section>
    </VStack>
  );
}

export default Monitoring;
