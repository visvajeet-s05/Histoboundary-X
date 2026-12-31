import React, { useState } from 'react';
import { Activity, PlugZap, Radio, Square, Zap } from 'lucide-react';
import { useTileStream } from '../../hooks/useTileStream';
import { getApiBaseUrl } from '../../services/apiClient';
import { Button, SectionTitle, Surface } from '../common/UI';

export interface LiveTileStreamPanelProps {
  slideId: string | null;
  tileSize: number;
  overlapPx: number;
  totalTiles: number;
  widthPx: number | null;
  heightPx: number | null;
}

export function LiveTileStreamPanel({
  slideId,
  tileSize,
  overlapPx,
  totalTiles,
  widthPx,
  heightPx,
}: LiveTileStreamPanelProps) {
  const { snapshot, connect, disconnect, reset, isConnected } = useTileStream({
    jobId: 'live',
    autoConnect: false,
  });
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const handleStartChunkedStream = async () => {
    setStarting(true);
    setStartError(null);
    reset();

    const base = getApiBaseUrl().replace(/\/+$/, '');
    const endpoint = `${base}/api/segmentation/stream-jobs`;

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slideId: slideId ?? 'active-slide',
          tileSize,
          overlapPx,
          widthPx: widthPx ?? 1200,
          heightPx: heightPx ?? 900,
          chunkSize: 1,
        }),
      });
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { detail?: string };
        throw new Error(body.detail ?? `HTTP ${resp.status} starting chunked tile stream.`);
      }
      const data = (await resp.json()) as { jobId: string };
      connect(data.jobId);
    } catch (err) {
      setStartError(
        err instanceof Error
          ? err.message
          : 'Failed to launch chunked WebSocket job. Confirm backend is running.'
      );
    } finally {
      setStarting(false);
    }
  };

  const stateColor =
    snapshot.connectionState === 'connected'
      ? 'bg-emerald-500'
      : snapshot.connectionState === 'connecting' || snapshot.connectionState === 'reconnecting'
      ? 'bg-amber-500 animate-pulse'
      : snapshot.connectionState === 'error'
      ? 'bg-red-500'
      : 'bg-slate-400';

  const maxLat = Math.max(10, ...snapshot.recentChunks.map((c) => c.latencyMs || 0));

  return (
    <Surface>
      <SectionTitle
        title="Real-Time WebSocket Tile Processing Stream"
        subtitle={`Chunked whole-slide telemetry via /ws/tiles/{job_id} · ${totalTiles} tiles configured`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <span className={`h-2 w-2 rounded-full ${stateColor}`} />
              {snapshot.connectionState.toUpperCase()}
            </span>
            {isConnected ? (
              <Button variant="secondary" onClick={disconnect}>
                <Square className="h-3 w-3" />
                Disconnect
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => connect('live')}>
                <PlugZap className="h-3.5 w-3.5" />
                Connect WS
              </Button>
            )}
            <Button
              variant="primary"
              disabled={starting}
              onClick={() => void handleStartChunkedStream()}
            >
              <Zap className="h-3.5 w-3.5" />
              {starting ? 'Starting…' : 'Stream Tile Plan'}
            </Button>
          </div>
        }
      />

      <div className="space-y-4 p-5">
        {startError ? (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {startError}
          </div>
        ) : null}

        {snapshot.errorMessage ? (
          <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            {snapshot.errorMessage}
          </div>
        ) : null}

        {/* Live progress bar */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
              <Radio className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              {snapshot.stage}
            </span>
            <span className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
              {snapshot.completedTiles}/{snapshot.totalTiles || totalTiles} tiles · {snapshot.progressPct}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0F766E] to-[#14B8A6] transition-all duration-150"
              style={{ width: `${snapshot.progressPct}%` }}
            />
          </div>
        </div>

        {/* Metrics strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Throughput
            </span>
            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {snapshot.throughputTilesPerSec > 0
                ? `${snapshot.throughputTilesPerSec.toFixed(1)} t/s`
                : '—'}
            </span>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Avg Tile Latency
            </span>
            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {snapshot.avgLatencyMs > 0 ? `${snapshot.avgLatencyMs.toFixed(1)} ms` : '—'}
            </span>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Peak Memory
            </span>
            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {snapshot.peakMemoryMb !== null ? `${snapshot.peakMemoryMb.toFixed(0)} MB` : '—'}
            </span>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              ETA
            </span>
            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {snapshot.etaSeconds !== null ? `${snapshot.etaSeconds.toFixed(1)} s` : '—'}
            </span>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Nuclei Count
            </span>
            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {snapshot.nucleiSoFar !== null ? snapshot.nucleiSoFar : '—'}
            </span>
          </div>
        </div>

        {/* Per-chunk latency bar sparkline */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Activity className="h-3 w-3" />
              Chunked Tile Latency Stream (ms)
            </span>
            <span className="font-mono truncate max-w-[280px]">
              {snapshot.wsUrl ?? 'No active WebSocket endpoint'}
            </span>
          </div>
          <div className="flex h-16 items-end gap-1 rounded border border-slate-200 bg-slate-950/95 px-2.5 py-2 dark:border-slate-800">
            {snapshot.recentChunks.length === 0 ? (
              <span className="m-auto font-mono text-[10px] text-slate-500">
                Click &quot;Stream Tile Plan&quot; to stream real-time chunk telemetry over WebSocket
              </span>
            ) : (
              snapshot.recentChunks.map((chunk, i) => {
                const pct = Math.max(10, Math.round(((chunk.latencyMs || 1) / maxLat) * 100));
                const barColor =
                  chunk.status === 'failed'
                    ? 'bg-red-500'
                    : chunk.status === 'skipped_background'
                    ? 'bg-slate-500'
                    : chunk.status === 'reconciled'
                    ? 'bg-teal-400'
                    : 'bg-sky-400';
                return (
                  <div
                    key={`${chunk.tileId}-${i}`}
                    title={`${chunk.tileId} · (${chunk.x}, ${chunk.y}) · ${chunk.latencyMs.toFixed(1)} ms · ${chunk.status}`}
                    className={`min-w-[4px] flex-1 rounded-t-xs transition-all ${barColor}`}
                    style={{ height: `${pct}%` }}
                  />
                );
              })
            )}
          </div>
        </div>
      </div>
    </Surface>
  );
}
