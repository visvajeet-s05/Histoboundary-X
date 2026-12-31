import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ServerOff, X } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import { getApiBaseUrl } from '../../services/apiClient';
import { Button, InlineNotice } from '../common/UI';

export function BackendModal() {
  const {
    backendModalOpen,
    setBackendModalOpen,
    systemStatus,
    sseConnected,
    checkingConnection,
    refreshConnection,
  } = useResearch();

  const [urlInput, setUrlInput] = useState(getApiBaseUrl() || '');

  useEffect(() => {
    if (backendModalOpen) {
      setUrlInput(getApiBaseUrl() || '');
    }
  }, [backendModalOpen]);

  if (!backendModalOpen) return null;

  const handleTest = async (e: React.FormEvent) => {
    e.preventDefault();
    await refreshConnection(urlInput.trim() || undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backend-modal-title"
    >
      <div className="w-full max-w-lg rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <h2 id="backend-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Compute Engine &amp; External GPU Server
          </h2>
          <button
            type="button"
            onClick={() => setBackendModalOpen(false)}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleTest} className="space-y-5 px-5 py-5">
          <InlineNotice tone={systemStatus.connected ? 'teal' : 'neutral'}>
            <div className="flex items-start gap-2">
              {systemStatus.connected ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              ) : (
                <ServerOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              )}
              <div className="text-xs">
                <p className="font-medium text-slate-900 dark:text-slate-100">
                  {systemStatus.connected
                    ? `Live Engine Connected · ${systemStatus.latencyMs ?? '—'} ms`
                    : 'Built-in engine unreachable'}
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                  {systemStatus.connected
                    ? `Real-time SSE stream: ${sseConnected ? 'connected' : 'reconnecting'}. H&E color deconvolution, Python 3.11 constrained bipartite reconciliation, and persistent storage are active.`
                    : systemStatus.errorMessage}
                </p>
              </div>
            </div>
          </InlineNotice>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            <div className="grid grid-cols-2 gap-y-1.5 font-mono">
              <span className="text-slate-500 dark:text-slate-400">Segmentation</span>
              <span className="text-right">H&amp;E Deconv (CPU)</span>
              <span className="text-slate-500 dark:text-slate-400">Reconciler</span>
              <span className="text-right">
                {systemStatus.services.worker.available ? 'Python 3.11 Active' : 'Unavailable'}
              </span>
              <span className="text-slate-500 dark:text-slate-400">Live Sync</span>
              <span className="text-right">{sseConnected ? 'SSE Connected' : 'Polling'}</span>
              <span className="text-slate-500 dark:text-slate-400">PyTorch GPU</span>
              <span className="text-right">
                {systemStatus.services.models.available ? 'Ready' : 'Optional / External'}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="fastapi-url-input" className="block text-xs font-medium text-slate-800 dark:text-slate-200">
              Optional External PyTorch FastAPI URL
            </label>
            <input
              id="fastapi-url-input"
              type="text"
              placeholder="Leave blank to use built-in live server (/api/*)"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Presets:</span>
              <button
                type="button"
                onClick={() => setUrlInput('')}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                Built-in (/api)
              </button>
              <button
                type="button"
                onClick={() => setUrlInput('http://localhost:8000')}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                http://localhost:8000
              </button>
              <button
                type="button"
                onClick={() => setUrlInput('/fastapi-proxy')}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                /fastapi-proxy
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Attach an external OpenSlide + HoVer-Net GPU server only when running whole-slide SVS
              pyramids or labeled benchmark splits. Probes{' '}
              <code className="font-mono">GET /api/health</code> and{' '}
              <code className="font-mono">GET /api/system/status</code>.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setBackendModalOpen(false)}
            >
              Close
            </Button>
            <Button type="submit" variant="primary" disabled={checkingConnection}>
              <RefreshCw className={`h-3.5 w-3.5 ${checkingConnection ? 'animate-spin' : ''}`} />
              {checkingConnection ? 'Testing...' : 'Save & Test Connection'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
