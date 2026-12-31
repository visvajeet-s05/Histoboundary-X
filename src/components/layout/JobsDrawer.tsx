import React from 'react';
import { Activity, ServerOff, Trash2, X } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import { Button, JobStateLabel } from '../common/UI';

export function JobsDrawer() {
  const {
    jobsDrawerOpen,
    setJobsDrawerOpen,
    jobs,
    removeJob,
    systemStatus,
    setBackendModalOpen,
    slides,
  } = useResearch();

  if (!jobsDrawerOpen) return null;

  const slideName = (id: string | null) =>
    id ? slides.find((s) => s.id === id)?.displayName ?? id : 'Batch';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-label="Batch job queue monitor"
      onClick={() => setJobsDrawerOpen(false)}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Job Queue ({jobs.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setJobsDrawerOpen(false)}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close job queue"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {!systemStatus.connected ? (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-700 dark:bg-slate-800/60">
              <div className="flex items-start gap-2.5">
                <ServerOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                <div className="space-y-2">
                  <p className="text-slate-700 dark:text-slate-200">
                    Live server connection is offline. Reconnect to view real-time segmentation,
                    reconciliation, and export jobs.
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setJobsDrawerOpen(false);
                      setBackendModalOpen(true);
                    }}
                  >
                    Configure backend
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {jobs.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-300 px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              No tracked jobs yet. Dispatched segmentation, reconciliation, or batch runs appear
              here with live progress.
            </div>
          ) : (
            jobs.map((job) => (
              <div
                key={job.jobId}
                className="rounded-md border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-800/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {job.type.charAt(0).toUpperCase() + job.type.slice(1)} · {slideName(job.slideId)}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {job.jobId} · {job.stage}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <JobStateLabel state={job.status} />
                    {job.status === 'completed' ||
                    job.status === 'failed' ||
                    job.status === 'cancelled' ? (
                      <button
                        type="button"
                        onClick={() => removeJob(job.jobId)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-700"
                        title="Dismiss job"
                        aria-label="Dismiss job"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded bg-slate-100 dark:bg-slate-700">
                  <div
                    className="h-full bg-[#0F766E] transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, job.progressPct))}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>{Math.round(job.progressPct)}%</span>
                  <span>
                    {job.completedUnits !== null && job.totalUnits !== null
                      ? `${job.completedUnits}/${job.totalUnits} units`
                      : new Date(job.startedAt).toLocaleTimeString()}
                  </span>
                </div>
                {job.errorMessage ? (
                  <p className="mt-1.5 text-[11px] text-red-700 dark:text-red-400">
                    {job.errorMessage}
                  </p>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
