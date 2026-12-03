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
import { Heading } from '@astryxdesign/core/Text';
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
      <div className="page-container">
        <div className="detail-head">
          <Button
            label="All transfers"
            variant="ghost"
            size="sm"
            href="/transfers"
            icon={<HiOutlineArrowLeft aria-hidden="true" />}
          />
        </div>
        <div className="card" aria-hidden="true">
          <SkeletonBlock width="40%" height={26} />
          <div className="mt-4">
            <SkeletonBlock width="100%" height={42} />
          </div>
        </div>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="page-container">
        <div className="detail-head">
          <Button
            label="All transfers"
            variant="ghost"
            size="sm"
            href="/transfers"
            icon={<HiOutlineArrowLeft aria-hidden="true" />}
          />
        </div>
        <EmptyState
          title="Transfer not found"
          action={
            <Button label="Retry" variant="secondary" onClick={() => load().catch(() => {})} />
          }
        >
          {loadError || 'This transfer may have been removed.'}
        </EmptyState>
      </div>
    );
  }

  const total = job.total_rows ?? null;
  const transferred = job.transferred_rows ?? 0;
  const pct = total ? Math.min(100, Math.round((transferred / total) * 100)) : null;

  return (
    <div className="page-container">
      <div className="detail-head">
        <Button
          label="All transfers"
          variant="ghost"
          size="sm"
          href="/transfers"
          icon={<HiOutlineArrowLeft aria-hidden="true" />}
        />
        <Freshness updatedAt={updatedAt} onRefresh={() => load()} stale={stale} />
      </div>

      <div className="page-header">
        <div>
          <Heading level={1}>Transfer detail</Heading>
          <p className="page-finding">
            {job.status === 'failed'
              ? 'This transfer failed. The error and logs explain what happened.'
              : job.status === 'running'
                ? 'This transfer is running. Progress updates every 3 seconds.'
                : job.status === 'completed'
                  ? `Completed ${formatNumber(transferred)} rows in ${formatDuration(job.started_at, job.completed_at)}.`
                  : 'This transfer did not complete.'}
          </p>
        </div>
        <div className="page-header-actions">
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
        </div>
      </div>

      <section className="card" aria-label="Source and target">
        <div className="transfer-summary-grid">
          <div>
            <div className="field-label">Source</div>
            <div className="object-name">{job.source_connection_name || 'Unknown'}</div>
            <div className="font-mono text-sm text-muted">{job.source_table}</div>
          </div>
          <HiOutlineArrowRight className="transfer-summary-arrow" aria-hidden="true" />
          <div>
            <div className="field-label">Target</div>
            <div className="object-name">{job.target_connection_name || 'Unknown'}</div>
            <div className="font-mono text-sm text-muted">{job.target_table}</div>
          </div>
        </div>
        {job.filter_query && (
          <div className="transfer-summary-extra">
            Filter <code className="font-mono">{job.filter_query}</code>
          </div>
        )}
      </section>

      <section className="card mt-6" aria-label="Progress">
        <div className="card-header">
          <h2 className="card-title">Progress</h2>
          {isLive && rate !== null && (
            <span className="text-sm text-muted" aria-live="polite">
              {formatRate(rate)}
            </span>
          )}
        </div>
        <div className="progress-figures">
          <div>
            <span className="stat-label">Transferred</span>
            <span className="row-total-value">{formatNumber(transferred)}</span>
          </div>
          <div>
            <span className="stat-label">Total</span>
            <span className="row-total-value">{formatNumber(total)}</span>
          </div>
          <div>
            <span className="stat-label">Duration</span>
            <span className="row-total-value">
              {formatDuration(job.started_at, job.completed_at)}
            </span>
          </div>
        </div>
        {(isLive || job.status === 'completed') && pct !== null && (
          <div className="mt-4">
            <ProgressBar
              label="Rows transferred"
              value={transferred}
              max={total ?? 0}
              hasValueLabel
              formatValueLabel={() => `${formatNumber(transferred)} of ${formatNumber(total)} rows`}
              variant={job.status === 'failed' ? 'error' : 'accent'}
            />
          </div>
        )}
        <span className="card-subtitle">
          {pct !== null ? `${pct}% of ${formatNumber(total)} rows` : 'Row total not available yet'}
        </span>
      </section>

      {job.error_message && (
        <section className="card mt-6" aria-label="Error">
          <h2 className="card-title">Error</h2>
          <p className="form-error font-mono mt-4">{job.error_message}</p>
        </section>
      )}

      <section className="card mt-6" aria-label="Execution logs">
        <div className="card-header">
          <h2 className="card-title">Execution logs</h2>
          <span className="card-subtitle">{logs.length} entries</span>
        </div>
        <div className="log-viewer" role="log" aria-live="polite" aria-relevant="additions">
          {logs.length === 0 ? (
            <p className="text-muted text-sm">No logs yet.</p>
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
          <p className="text-sm text-muted">
            Rows already staged are discarded. The target table is left untouched.
          </p>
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
          <p className="text-sm text-muted">
            This permanently removes the transfer record and its execution logs.
          </p>
        </Modal>
      )}
    </div>
  );
}

export default TransferDetail;
