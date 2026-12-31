import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../services/apiClient';
import type { SegmentationJob } from '../types/research';

const TERMINAL_STATES = new Set(['completed', 'failed', 'cancelled']);

export interface UseJobPollingResult {
  job: SegmentationJob | null;
  setJob: (job: SegmentationJob | null) => void;
  polling: boolean;
  pollError: string | null;
  cancelActiveJob: () => Promise<void>;
}

/**
 * Polls GET /api/jobs/{jobId} while the job is queued or running.
 * Automatically stops once a terminal state is reached or on unmount.
 */
export function useJobPolling(
  initialJob: SegmentationJob | null = null,
  intervalMs = 2000
): UseJobPollingResult {
  const [job, setJobState] = useState<SegmentationJob | null>(initialJob);
  const [pollError, setPollError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const polling = Boolean(job && !TERMINAL_STATES.has(job.status));

  const setJob = useCallback((next: SegmentationJob | null) => {
    setPollError(null);
    setJobState(next);
  }, []);

  useEffect(() => {
    if (!job || TERMINAL_STATES.has(job.status)) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const tick = async () => {
      try {
        const updated = await apiClient.getJob(job.jobId);
        if (!cancelled) {
          setJobState(updated);
          setPollError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setPollError(
            err instanceof Error ? err.message : 'Lost connection while polling job status.'
          );
        }
      }
    };

    timerRef.current = window.setTimeout(() => {
      void tick();
    }, intervalMs);

    return () => {
      cancelled = true;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [job, intervalMs]);

  const cancelActiveJob = useCallback(async () => {
    if (!job) return;
    try {
      const updated = await apiClient.cancelJob(job.jobId);
      setJobState(updated);
      setPollError(null);
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Failed to cancel backend job.');
    }
  }, [job]);

  return { job, setJob, polling, pollError, cancelActiveJob };
}
