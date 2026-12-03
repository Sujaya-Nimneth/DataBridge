/**
 * Transfer detail — the sharable answer to "did it finish, and why did it fail?".
 *
 * Promoted from a modal state to /transfers/:id so it deep-links and Back is
 * predictable. The live strip computes rows/sec from transferred_rows deltas
 * and states a stale state when a poll fails; nothing is labelled "live"
 * without a current source.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { transfersAPI } from '../api/client';
import { usePolling } from '../hooks/usePolling';
import { Freshness, SkeletonBlock, EmptyState } from '../components/States';
import Modal from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import {
  HiOutlineArrowRight,
  HiOutlineArrowLeft,
  HiOutlineStop,
  HiOutlineRefresh,
  HiOutlineTrash,
} from 'react-icons/hi';
import { formatDuration, formatLogTime, formatNumber, formatRate } from '../utils/format';

function TransferDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [job, setJob] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [stale, setStale] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Keep the previous sample to derive a real rate, never a decorative pulse.
  const sampleRef = useRef(null);
  const [rate, setRate] = useState(null);

  const load = useCallback(
    async (signal) => {
      try {
        const [jobRes, logsRes] = await Promise.all([
          transfersAPI.get(id, signal),
          transfersAPI.getLogs(id, signal),
        ]);
        const next = jobRes.data;
        const now = Date.now();
        const prev = sampleRef.current;
        if (prev && next.transferred_rows > prev.rows && now > prev.at) {
          const rowsPerSec = ((next.transferred_rows - prev.rows) * 1000) / (now - prev.at);
          setRate(rowsPerSec);
        }
        sampleRef.current = { rows: next.transferred_rows, at: now };
        setJob(next);
        setLogs(logsRes.data);
        setUpdatedAt(new Date());
        setStale(false);
        setLoadError(null);
        return next;
      } catch (err) {
        if (err.name === 'CanceledError' || err.name === 'AbortError') throw err;
        setLoadError("Couldn't load this transfer.");
        setStale(true);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(() => {});
    return () => controller.abort();
  }, [load]);

  const isLive = job?.status === 'running' || job?.status === 'pending';
  const { error: pollError } = usePolling(load, 3000, Boolean(isLive), false);

  useEffect(() => {
    if (pollError) setStale(true);
  }, [pollError]);

  const cancelTransfer = async () => {
    try {
      await transfersAPI.cancel(id);
      toast.success('Transfer cancelled');
      setConfirmCancel(false);
      load();
    } catch {
      toast.error("Couldn't cancel this transfer. It may have already finished.");
    }
  };

  const deleteTransfer = async () => {
    try {
      await transfersAPI.delete(id);
      toast.success('Transfer deleted');
      navigate('/transfers');
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't delete this transfer.");
      setConfirmDelete(false);
    }
  };

  const handleRerun = () => {
    if (!job) return;
    const params = new URLSearchParams({ new: '1' });
    if (job.source_connection_id) params.set('source', job.source_connection_id);
    if (job.target_connection_id) params.set('target', job.target_connection_id);
    if (job.source_schema) params.set('source_schema', job.source_schema);
    if (job.source_table) params.set('source_table', job.source_table);
    if (job.target_schema) params.set('target_schema', job.target_schema);
    if (job.target_table) params.set('target_table', job.target_table);
    navigate(`/transfers?${params.toString()}`);
  };

  if (loading) {
    return (
      <VStack gap={4} padding={4}>
        <HStack>
          <Button
            label="All transfers"
            variant="ghost"
            size="sm"
            href="/transfers"
            icon={<HiOutlineArrowLeft aria-hidden="true" />}
          />
        </HStack>
        <Card aria-hidden="true">
          <VStack gap={3}>
            <SkeletonBlock width="40%" height={26} />
            <SkeletonBlock width="100%" height={42} />
          </VStack>
        </Card>
      </VStack>
    );
  }

  if (!job) {
    return (
      <VStack gap={4} padding={4}>
        <HStack>
          <Button
            label="All transfers"
            variant="ghost"
            size="sm"
            href="/transfers"
            icon={<HiOutlineArrowLeft aria-hidden="true" />}
          />
        </HStack>
        <Card>
          <EmptyState
            title="Transfer not found"
            action={
              <Button label="Retry" variant="secondary" onClick={() => load().catch(() => {})} />
            }
          >
            {loadError || 'This transfer may have been removed.'}
          </EmptyState>
        </Card>
      </VStack>
    );
  }

  const total = job.total_rows ?? null;
  const transferred = job.transferred_rows ?? 0;
  const pct = total ? Math.min(100, Math.round((transferred / total) * 100)) : null;

  return (
    <VStack gap={4} padding={4}>
      <HStack justify="between" align="center" wrap="wrap" gap={3}>
        <Button
          label="All transfers"
          variant="ghost"
          size="sm"
          href="/transfers"
          icon={<HiOutlineArrowLeft aria-hidden="true" />}
        />
        <Freshness updatedAt={updatedAt} onRefresh={() => load()} stale={stale} />
      </HStack>

      <HStack justify="between" align="start" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={1}>Transfer detail</Heading>
          <Text color="secondary">
            {job.status === 'failed'
              ? 'This transfer failed. The error and logs explain what happened.'
              : job.status === 'running'
                ? 'This transfer is running. Progress updates every 3 seconds.'
                : job.status === 'completed'
                  ? `Completed ${formatNumber(transferred)} rows in ${formatDuration(job.started_at, job.completed_at)}.`
                  : 'This transfer did not complete.'}
          </Text>
        </VStack>
        <HStack gap={2} align="center" wrap="wrap">
          <StatusBadge status={job.status} />
          {isLive ? (
            <Button
              label="Cancel transfer"
              variant="destructive"
              onClick={() => setConfirmCancel(true)}
              icon={<HiOutlineStop aria-hidden="true" />}
            />
          ) : (
            <>
              <Button
                label="Re-run transfer"
                variant="secondary"
                onClick={handleRerun}
                icon={<HiOutlineRefresh aria-hidden="true" />}
              />
              <Button
                label="Delete"
                variant="ghost"
                onClick={() => setConfirmDelete(true)}
                icon={<HiOutlineTrash aria-hidden="true" />}
              />
            </>
          )}
        </HStack>
      </HStack>

      <section aria-label="Source and target">
        <Card>
          <VStack gap={3}>
            <Grid columns={{ minWidth: 160, max: 3 }} gap={3} align="center">
              <VStack gap={0.5}>
                <Text type="label" color="secondary">
                  Source
                </Text>
                <Text weight="semibold" size="lg">
                  {job.source_connection_name || 'Unknown'}
                </Text>
                <Text type="code" size="sm" color="secondary">
                  {job.source_table}
                </Text>
              </VStack>
              <HStack justify="center">
                <HiOutlineArrowRight aria-hidden="true" />
              </HStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">
                  Target
                </Text>
                <Text weight="semibold" size="lg">
                  {job.target_connection_name || 'Unknown'}
                </Text>
                <Text type="code" size="sm" color="secondary">
                  {job.target_table}
                </Text>
              </VStack>
            </Grid>
            {job.filter_query && (
              <HStack gap={2} align="center" wrap="wrap">
                <Text type="supporting" color="secondary">
                  Filter
                </Text>
                <Text type="code" size="sm">
                  {job.filter_query}
                </Text>
              </HStack>
            )}
          </VStack>
        </Card>
      </section>

      <section aria-label="Progress">
        <Card>
          <VStack gap={3}>
            <HStack justify="between" align="center">
              <Heading level={2}>Progress</Heading>
              {isLive && rate !== null && (
                <Text type="supporting" color="secondary" aria-live="polite" hasTabularNumbers>
                  {formatRate(rate)}
                </Text>
              )}
            </HStack>
            <Grid columns={{ minWidth: 140, max: 3 }} gap={3}>
              <VStack gap={0.5}>
                <Text type="supporting" color="secondary">
                  Transferred
                </Text>
                <Text type="display-3" weight="bold" hasTabularNumbers>
                  {formatNumber(transferred)}
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="supporting" color="secondary">
                  Total
                </Text>
                <Text type="display-3" weight="bold" hasTabularNumbers>
                  {formatNumber(total)}
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="supporting" color="secondary">
                  Duration
                </Text>
                <Text type="display-3" weight="bold" hasTabularNumbers>
                  {formatDuration(job.started_at, job.completed_at)}
                </Text>
              </VStack>
            </Grid>
            {(isLive || job.status === 'completed') && pct !== null && (
              <ProgressBar
                label="Rows transferred"
                value={transferred}
                max={total ?? 0}
                hasValueLabel
                formatValueLabel={() =>
                  `${formatNumber(transferred)} of ${formatNumber(total)} rows`
                }
                variant={job.status === 'failed' ? 'error' : 'accent'}
              />
            )}
            <Text type="supporting" color="secondary">
              {pct !== null
                ? `${pct}% of ${formatNumber(total)} rows`
                : 'Row total not available yet'}
            </Text>
          </VStack>
        </Card>
      </section>

      {job.error_message && (
        <section aria-label="Error">
          <Banner
            status="error"
            role="alert"
            title="Transfer error"
            description={job.error_message}
            collapsible={false}
            container="card"
          />
        </section>
      )}

      <section aria-label="Execution logs">
        <Card>
          <VStack gap={3}>
            <HStack justify="between" align="baseline">
              <Heading level={2}>Execution logs</Heading>
              <Text type="supporting" color="secondary">
                {logs.length} entries
              </Text>
            </HStack>
            <div className="log-viewer" role="log" aria-live="polite" aria-relevant="additions">
              {logs.length === 0 ? (
                <Text type="supporting" color="secondary">
                  No logs yet.
                </Text>
              ) : (
                logs.map((log) => (
                  <div key={log.id} className="log-entry">
                    <time className="log-time" dateTime={log.timestamp}>
                      {formatLogTime(log.timestamp)}
                    </time>
                    <span className={`log-level ${log.level}`}>{log.level}</span>
                    <span className="log-message">{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </VStack>
        </Card>
      </section>

      {confirmCancel && (
        <Modal
          title="Cancel this transfer?"
          maxWidth="440px"
          onClose={() => setConfirmCancel(false)}
          footer={
            <>
              <Button
                label="Keep running"
                variant="secondary"
                onClick={() => setConfirmCancel(false)}
              />
              <Button label="Cancel transfer" variant="destructive" onClick={cancelTransfer} />
            </>
          }
        >
          <Text type="supporting" color="secondary">
            Rows already staged are discarded. The target table is left untouched.
          </Text>
        </Modal>
      )}

      {confirmDelete && (
        <Modal
          title="Delete this transfer?"
          maxWidth="440px"
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <Button label="Cancel" variant="secondary" onClick={() => setConfirmDelete(false)} />
              <Button label="Delete transfer" variant="destructive" onClick={deleteTransfer} />
            </>
          }
        >
          <Text type="supporting" color="secondary">
            This permanently removes the transfer record and its execution logs.
          </Text>
        </Modal>
      )}
    </VStack>
  );
}

export default TransferDetail;
