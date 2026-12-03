/**
 * Dashboard — answers "is anything failing right now, and what ran today?".
 */

import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { monitoringAPI } from '../api/client';
import { HiOutlineClipboardList, HiOutlineDatabase } from 'react-icons/hi';
import { SkeletonBlock, Freshness, EmptyState, InlineError } from '../components/States';
import { StatusBadge } from '../components/StatusBadge';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { formatNumber, formatRelativeTime } from '../utils/format';

function Kpi({ label, value, unit, to }) {
  const card = (
    <Card padding={3}>
      <VStack gap={1}>
        <Text type="supporting" color="secondary">
          {label}
        </Text>
        <HStack gap={1} align="baseline">
          <Text type="display-3" weight="bold" hasTabularNumbers>
            {value}
          </Text>
          {unit && (
            <Text type="supporting" color="secondary">
              {unit}
            </Text>
          )}
        </HStack>
      </VStack>
    </Card>
  );

  return to ? (
    <Link className="stat-card-link" to={to}>
      {card}
    </Link>
  ) : (
    card
  );
}

function Finding({ stats }) {
  if (!stats) return null;
  if (stats.failed_today > 0) {
    return (
      <HStack gap={2} align="center" wrap="wrap">
        <Badge variant="error" label="Attention" />
        <Text color="secondary">
          {stats.failed_today} transfer{stats.failed_today === 1 ? '' : 's'} failed today.{' '}
          <Link to="/transfers">Review the failures</Link>
        </Text>
      </HStack>
    );
  }
  if (stats.running_transfers > 0) {
    return (
      <Text as="p" color="secondary">
        {stats.running_transfers} transfer{stats.running_transfers === 1 ? '' : 's'} running now.{' '}
        <Link to="/transfers">Watch progress</Link>.
      </Text>
    );
  }
  return (
    <Text as="p" color="secondary">
      No failures today. {stats.completed_today} transfer
      {stats.completed_today === 1 ? '' : 's'} completed.
    </Text>
  );
}

function Dashboard() {
  const [stats, setStats] = useState(null);
  const [activity, setActivity] = useState([]);
  const [connStatuses, setConnStatuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);

  const loadDashboard = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setLoadError(null);
    try {
      const [statsRes, activityRes, connRes] = await Promise.all([
        monitoringAPI.getDashboard(),
        monitoringAPI.getActivity(5),
        monitoringAPI.getConnectionStatuses(),
      ]);
      setStats(statsRes.data);
      setActivity(activityRes.data);
      setConnStatuses(connRes.data);
      setUpdatedAt(new Date());
    } catch (err) {
      setLoadError(err.response?.data?.message || "Couldn't load dashboard data.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  return (
    <VStack gap={4} padding={4}>
      <HStack justify="between" align="start" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={1}>Dashboard</Heading>
          {!loading && !loadError && <Finding stats={stats} />}
        </VStack>
        <HStack gap={3} align="center" wrap="wrap">
          <Freshness
            updatedAt={updatedAt}
            onRefresh={() => loadDashboard(true)}
            loading={loading || refreshing}
            stale={Boolean(loadError && stats)}
          />
          <Button label="New transfer" variant="primary" href="/transfers?new=1" />
        </HStack>
      </HStack>

      {loadError && (
        <InlineError
          message={`${loadError} Data below may be out of date.`}
          onRetry={loadDashboard}
        />
      )}

      {loading ? (
        <Grid columns={{ minWidth: 160, max: 6 }} gap={3} aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Card key={i} padding={3}>
              <VStack gap={2}>
                <SkeletonBlock width="70%" height={12} />
                <SkeletonBlock width="45%" height={26} />
              </VStack>
            </Card>
          ))}
        </Grid>
      ) : (
        <Grid columns={{ minWidth: 160, max: 6 }} gap={3}>
          <Kpi label="Connections" value={stats?.total_connections ?? '–'} to="/connections" />
          <Kpi label="Reachable" value={stats?.active_connections ?? '–'} />
          <Kpi label="Running" value={stats?.running_transfers ?? '–'} to="/transfers" />
          <Kpi label="Completed today" value={stats?.completed_today ?? '–'} />
          <Kpi label="Failed today" value={stats?.failed_today ?? '–'} />
          <Kpi
            label="Finished successfully"
            value={stats ? `${stats.success_rate}` : '–'}
            unit={stats ? '%' : undefined}
          />
        </Grid>
      )}

      <Grid columns={{ minWidth: 320, max: 2 }} gap={4}>
        <section aria-labelledby="recent-activity-title">
          <Card>
            <VStack gap={3}>
              <HStack justify="between" align="center" gap={2}>
                <VStack gap={0.5}>
                  <Heading level={2} id="recent-activity-title">
                    Recent activity
                  </Heading>
                  <Text type="supporting" color="secondary">
                    Latest 5 transfer operations
                  </Text>
                </VStack>
                <Button label="View all" variant="ghost" size="sm" href="/transfers" />
              </HStack>
              {loading ? (
                <VStack gap={2} aria-hidden="true">
                  {Array.from({ length: 3 }, (_, i) => (
                    <SkeletonBlock key={i} width="100%" height={18} />
                  ))}
                </VStack>
              ) : activity.length === 0 ? (
                <EmptyState
                  icon={HiOutlineClipboardList}
                  title="No transfers yet"
                  action={<Button label="Add a connection" variant="primary" href="/connections" />}
                >
                  Create a connection, then move your first table.
                </EmptyState>
              ) : (
                <VStack gap={3}>
                  {activity.map((item) => (
                    <HStack key={item.id} justify="between" align="center" gap={3}>
                      <VStack gap={1}>
                        <Link className="activity-description" to={`/transfers/${item.id}`}>
                          {item.description}
                        </Link>
                        <HStack gap={2} align="center">
                          <StatusBadge status={item.status} />
                          <Text type="supporting" color="secondary">
                            <time dateTime={item.timestamp}>
                              {formatRelativeTime(item.timestamp)}
                            </time>
                          </Text>
                        </HStack>
                      </VStack>
                    </HStack>
                  ))}
                </VStack>
              )}
            </VStack>
          </Card>
        </section>

        <section aria-labelledby="connection-health-title">
          <Card>
            <VStack gap={3}>
              <HStack justify="between" align="center" gap={2}>
                <VStack gap={0.5}>
                  <Heading level={2} id="connection-health-title">
                    Connection health
                  </Heading>
                  <Text type="supporting" color="secondary">
                    Most recent test per database
                  </Text>
                </VStack>
                <Button label="View all" variant="ghost" size="sm" href="/connections" />
              </HStack>
              {loading ? (
                <VStack gap={2} aria-hidden="true">
                  {Array.from({ length: 2 }, (_, i) => (
                    <SkeletonBlock key={i} width="100%" height={42} />
                  ))}
                </VStack>
              ) : connStatuses.length === 0 ? (
                <EmptyState
                  icon={HiOutlineDatabase}
                  title="No connections yet"
                  action={<Button label="Add a connection" variant="primary" href="/connections" />}
                >
                  Add a PostgreSQL or MySQL database to get started.
                </EmptyState>
              ) : (
                <VStack as="ul" gap={2} className="object-list">
                  {connStatuses.map((conn) => (
                    <HStack
                      as="li"
                      key={conn.id}
                      justify="between"
                      align="center"
                      gap={2}
                      className="object-row"
                    >
                      <HStack gap={2} align="center">
                        <Badge
                          variant="neutral"
                          label={conn.db_type === 'postgresql' ? 'PG' : 'MY'}
                        />
                        <Text maxLines={1}>{conn.name}</Text>
                      </HStack>
                      <StatusBadge status={conn.status} />
                    </HStack>
                  ))}
                </VStack>
              )}
            </VStack>
          </Card>
        </section>
      </Grid>

      {!loading && stats?.total_rows_transferred > 0 && (
        <section aria-label="Total rows transferred">
          <Card>
            <HStack justify="between" align="center" wrap="wrap" gap={3}>
              <VStack gap={0.5}>
                <Text type="supporting" color="secondary">
                  Total rows transferred
                </Text>
                <Text type="display-2" weight="bold" hasTabularNumbers>
                  {formatNumber(stats.total_rows_transferred)}
                </Text>
              </VStack>
              <Text type="supporting" color="secondary">
                Across {stats.total_transfers ?? 0} transfers
              </Text>
            </HStack>
          </Card>
        </section>
      )}
    </VStack>
  );
}

export default Dashboard;
