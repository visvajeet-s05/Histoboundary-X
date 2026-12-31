export type TileStreamEventType =
  | 'connected'
  | 'job_started'
  | 'tile_chunk'
  | 'reconciliation_progress'
  | 'job_completed'
  | 'job_failed'
  | 'job_cancelled'
  | 'heartbeat'
  | 'error';

export interface TileChunkMetric {
  chunkIndex: number;
  totalChunks: number;
  tileId: string;
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
  status: 'queued' | 'processing' | 'segmented' | 'skipped_background' | 'reconciled' | 'failed';
  latencyMs: number;
  nucleiDetected: number | null;
  tissueRatio: number | null;
  memoryMb: number | null;
  throughputTilesPerSec: number;
  progressPct: number;
  etaSeconds: number | null;
  timestamp: string;
}

export interface TileStreamMessage {
  event: TileStreamEventType;
  jobId: string;
  slideId?: string | null;
  stage?: string;
  progressPct?: number;
  completedTiles?: number;
  totalTiles?: number;
  nucleiSoFar?: number | null;
  throughputTilesPerSec?: number;
  avgLatencyMs?: number;
  peakMemoryMb?: number | null;
  etaSeconds?: number | null;
  chunk?: TileChunkMetric;
  message?: string;
  source?: 'fastapi_ws' | 'local_ws' | 'sse_fallback';
  timestamp: string;
}

export interface TileStreamSnapshot {
  connectionState: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';
  wsUrl: string | null;
  source: 'fastapi_ws' | 'local_ws' | 'sse_fallback' | null;
  jobId: string | null;
  stage: string;
  progressPct: number;
  completedTiles: number;
  totalTiles: number;
  nucleiSoFar: number | null;
  throughputTilesPerSec: number;
  avgLatencyMs: number;
  peakMemoryMb: number | null;
  etaSeconds: number | null;
  recentChunks: TileChunkMetric[];
  lastMessageAt: string | null;
  errorMessage: string | null;
}

export function buildTileStreamWebSocketUrl(baseUrl: string, jobId = 'live'): string | null {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  const safeJob = encodeURIComponent(jobId || 'live');
  if (!trimmed) {
    if (typeof window === 'undefined') return null;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/tiles/${safeJob}`;
  }
  if (trimmed.startsWith('/')) {
    if (typeof window === 'undefined') return null;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${trimmed}/ws/tiles/${safeJob}`;
  }
  if (trimmed.startsWith('https://')) {
    return `wss://${trimmed.slice('https://'.length)}/ws/tiles/${safeJob}`;
  }
  if (trimmed.startsWith('http://')) {
    return `ws://${trimmed.slice('http://'.length)}/ws/tiles/${safeJob}`;
  }
  if (trimmed.startsWith('ws://') || trimmed.startsWith('wss://')) {
    return `${trimmed}/ws/tiles/${safeJob}`;
  }
  return null;
}

export function parseTileStreamMessage(raw: string): TileStreamMessage | null {
  try {
    const parsed = JSON.parse(raw) as Partial<TileStreamMessage>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.event !== 'string') {
      return null;
    }
    return {
      event: parsed.event as TileStreamEventType,
      jobId: typeof parsed.jobId === 'string' ? parsed.jobId : 'live',
      slideId: typeof parsed.slideId === 'string' ? parsed.slideId : null,
      stage: typeof parsed.stage === 'string' ? parsed.stage : undefined,
      progressPct: typeof parsed.progressPct === 'number' ? Math.max(0, Math.min(100, parsed.progressPct)) : undefined,
      completedTiles: typeof parsed.completedTiles === 'number' ? parsed.completedTiles : undefined,
      totalTiles: typeof parsed.totalTiles === 'number' ? parsed.totalTiles : undefined,
      nucleiSoFar: typeof parsed.nucleiSoFar === 'number' ? parsed.nucleiSoFar : null,
      throughputTilesPerSec:
        typeof parsed.throughputTilesPerSec === 'number' ? parsed.throughputTilesPerSec : undefined,
      avgLatencyMs: typeof parsed.avgLatencyMs === 'number' ? parsed.avgLatencyMs : undefined,
      peakMemoryMb: typeof parsed.peakMemoryMb === 'number' ? parsed.peakMemoryMb : null,
      etaSeconds: typeof parsed.etaSeconds === 'number' ? parsed.etaSeconds : null,
      chunk: parsed.chunk,
      message: typeof parsed.message === 'string' ? parsed.message : undefined,
      source: parsed.source,
      timestamp: typeof parsed.timestamp === 'string' ? parsed.timestamp : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function createInitialTileStreamSnapshot(): TileStreamSnapshot {
  return {
    connectionState: 'idle',
    wsUrl: null,
    source: null,
    jobId: null,
    stage: 'Waiting for stream connection',
    progressPct: 0,
    completedTiles: 0,
    totalTiles: 0,
    nucleiSoFar: null,
    throughputTilesPerSec: 0,
    avgLatencyMs: 0,
    peakMemoryMb: null,
    etaSeconds: null,
    recentChunks: [],
    lastMessageAt: null,
    errorMessage: null,
  };
}

export function reduceTileStreamSnapshot(
  prev: TileStreamSnapshot,
  msg: TileStreamMessage
): TileStreamSnapshot {
  const recentChunks = msg.chunk
    ? [...prev.recentChunks.slice(-47), msg.chunk]
    : prev.recentChunks;

  const completedTiles = msg.completedTiles ?? prev.completedTiles;
  const totalTiles = msg.totalTiles ?? prev.totalTiles;
  const progressPct =
    msg.progressPct ??
    (totalTiles > 0 ? Math.min(100, Math.round((completedTiles / totalTiles) * 100)) : prev.progressPct);

  const avgLatencyMs =
    msg.avgLatencyMs ??
    (recentChunks.length > 0
      ? Number(
          (
            recentChunks.reduce((s, c) => s + (c.latencyMs || 0), 0) / recentChunks.length
          ).toFixed(1)
        )
      : prev.avgLatencyMs);

  let stage = msg.stage ?? prev.stage;
  if (msg.event === 'job_completed') stage = msg.stage ?? 'Chunked tile processing completed';
  else if (msg.event === 'job_failed') stage = msg.stage ?? msg.message ?? 'Stream job failed';
  else if (msg.event === 'job_cancelled') stage = msg.stage ?? 'Stream job cancelled';

  return {
    ...prev,
    source: msg.source ?? prev.source,
    jobId: msg.jobId || prev.jobId,
    stage,
    progressPct: msg.event === 'job_completed' ? 100 : progressPct,
    completedTiles,
    totalTiles,
    nucleiSoFar: msg.nucleiSoFar !== undefined ? msg.nucleiSoFar : prev.nucleiSoFar,
    throughputTilesPerSec:
      msg.throughputTilesPerSec ?? msg.chunk?.throughputTilesPerSec ?? prev.throughputTilesPerSec,
    avgLatencyMs,
    peakMemoryMb: msg.peakMemoryMb !== undefined ? msg.peakMemoryMb : prev.peakMemoryMb,
    etaSeconds: msg.etaSeconds !== undefined ? msg.etaSeconds : prev.etaSeconds,
    recentChunks,
    lastMessageAt: msg.timestamp,
    errorMessage: msg.event === 'job_failed' || msg.event === 'error' ? (msg.message ?? stage) : null,
  };
}
