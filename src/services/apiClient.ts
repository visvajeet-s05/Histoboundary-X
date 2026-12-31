import type {
  BoundaryRecord,
  CandidateAssociation,
  Experiment,
  ExperimentConfiguration,
  ExperimentMetrics,
  ExportArtifact,
  NucleusInstance,
  ReconciliationResult,
  SegmentationConfig,
  SegmentationJob,
  SegmentationModel,
  Slide,
  SlideMetadata,
  SupportedFormat,
  SystemStatus,
  Tile,
  UncertaintySummary,
} from '../types/research';

export class ApiError extends Error {
  public readonly status: number | null;
  public readonly code: 'NETWORK' | 'TIMEOUT' | 'NOT_FOUND' | 'VALIDATION' | 'SERVER' | 'UNKNOWN';
  public readonly detail: string;

  constructor(
    message: string,
    status: number | null,
    code: ApiError['code'],
    detail?: string
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail ?? message;
  }
}

const DEFAULT_BASE_URL =
  ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL?.trim()) ??
  '';

let runtimeBaseUrl = DEFAULT_BASE_URL;
let runtimeAuthToken: string | null = null;

export function setApiBaseUrl(url: string): void {
  runtimeBaseUrl = url.trim().replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  return runtimeBaseUrl;
}

export function setAuthToken(token: string | null): void {
  runtimeAuthToken = token;
}

function buildUrl(path: string): string {
  if (!runtimeBaseUrl) {
    throw new ApiError(
      'No Python FastAPI backend URL configured.',
      null,
      'NETWORK',
      'Set VITE_API_BASE_URL in .env or enter the FastAPI server URL under Backend Settings.'
    );
  }
  return `${runtimeBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 10000, headers, signal, ...rest } = options;
  const url = buildUrl(path);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

  const combinedSignal = signal
    ? (() => {
        signal.addEventListener('abort', () => controller.abort(), { once: true });
        return controller.signal;
      })()
    : controller.signal;

  try {
    const response = await fetch(url, {
      ...rest,
      signal: combinedSignal,
      headers: {
        Accept: 'application/json',
        ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
        ...(runtimeAuthToken ? { Authorization: `Bearer ${runtimeAuthToken}` } : {}),
        ...headers,
      },
    });

    if (!response.ok) {
      let detail = response.statusText;
      try {
        const body = (await response.json()) as { detail?: string; message?: string };
        detail = body.detail ?? body.message ?? detail;
      } catch {
        // Keep statusText if body is not JSON
      }
      if (response.status === 404) {
        throw new ApiError(`Endpoint not found (${path})`, 404, 'NOT_FOUND', detail);
      }
      if (response.status === 422) {
        throw new ApiError('Validation failed on request payload.', 422, 'VALIDATION', detail);
      }
      if (response.status >= 500) {
        throw new ApiError('Backend server encountered an error.', response.status, 'SERVER', detail);
      }
      throw new ApiError(`HTTP ${response.status}: ${detail}`, response.status, 'UNKNOWN', detail);
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Request timed out while contacting FastAPI backend.', null, 'TIMEOUT');
    }
    throw new ApiError(
      'Unable to reach the Python FastAPI backend.',
      null,
      'NETWORK',
      err instanceof Error ? err.message : 'Network failure'
    );
  } finally {
    window.clearTimeout(timeout);
  }
}

export function createDisconnectedStatus(baseUrl: string, errorMessage: string): SystemStatus {
  const unavailable = (name: string, detail: string) => ({
    name,
    available: false,
    detail,
  });
  return {
    connected: false,
    baseUrl,
    apiVersion: null,
    lastCheckedAt: new Date().toISOString(),
    latencyMs: null,
    services: {
      api: unavailable('FastAPI Gateway', errorMessage),
      database: unavailable('Experiment Database', 'Unreachable while backend is disconnected'),
      worker: unavailable('Inference Worker Queue', 'Unreachable while backend is disconnected'),
      models: unavailable('PyTorch Model Registry', 'No backend model registry available'),
      storage: unavailable('Slide Artifact Storage', 'Unreachable while backend is disconnected'),
    },
    supportedFormats: ['SVS', 'DICOM', 'TIFF', 'BIGTIFF', 'NDPI', 'PNG', 'JPEG'] as SupportedFormat[],
    errorMessage,
  };
}

/**
 * Authoritative FastAPI integration contract (mirrors Section 7.1 of HistoBoundary-X spec).
 */
export const apiClient = {
  // Health
  async getHealth(): Promise<{ status: string; version?: string }> {
    return requestJson<{ status: string; version?: string }>('/api/health', { timeoutMs: 4000 });
  },

  async getSystemStatus(): Promise<SystemStatus> {
    const baseUrl = getApiBaseUrl();
    if (!baseUrl) {
      return createDisconnectedStatus(
        '',
        'VITE_API_BASE_URL is not configured. Connect a Python FastAPI server or inspect the isolated DEMO fixture.'
      );
    }
    const start = performance.now();
    try {
      const health = await requestJson<{ status: string; version?: string }>('/api/health', {
        timeoutMs: 4000,
      });
      const latencyMs = Math.round(performance.now() - start);
      try {
        const status = await requestJson<SystemStatus>('/api/system/status', { timeoutMs: 4000 });
        return {
          ...status,
          connected: true,
          baseUrl,
          latencyMs,
          lastCheckedAt: new Date().toISOString(),
          errorMessage: null,
        };
      } catch {
        return {
          connected: health.status === 'ok' || health.status === 'healthy',
          baseUrl,
          apiVersion: health.version ?? null,
          lastCheckedAt: new Date().toISOString(),
          latencyMs,
          services: {
            api: { name: 'FastAPI Gateway', available: true, detail: `Healthy (${latencyMs} ms)` },
            database: { name: 'Experiment Database', available: false, detail: '/api/system/status not exposed' },
            worker: { name: 'Inference Worker Queue', available: false, detail: '/api/system/status not exposed' },
            models: { name: 'PyTorch Model Registry', available: false, detail: 'Query /api/models for status' },
            storage: { name: 'Slide Artifact Storage', available: false, detail: '/api/system/status not exposed' },
          },
          supportedFormats: ['SVS', 'TIFF', 'BIGTIFF', 'NDPI', 'PNG', 'JPEG'],
          errorMessage: null,
        };
      }
    } catch (err) {
      return createDisconnectedStatus(
        baseUrl,
        err instanceof ApiError ? err.detail : 'Failed to reach FastAPI health endpoint.'
      );
    }
  },

  // Slides
  getSlides: () => requestJson<Slide[]>('/api/slides'),
  getSlide: (slideId: string) => requestJson<Slide>(`/api/slides/${encodeURIComponent(slideId)}`),
  getSlideMetadata: (slideId: string) =>
    requestJson<SlideMetadata>(`/api/slides/${encodeURIComponent(slideId)}/metadata`),
  getSlideTiles: (slideId: string) =>
    requestJson<Tile[]>(`/api/slides/${encodeURIComponent(slideId)}/tiles`),

  // Models & Segmentation
  getModels: () => requestJson<SegmentationModel[]>('/api/models'),
  getModel: (modelId: string) =>
    requestJson<SegmentationModel>(`/api/models/${encodeURIComponent(modelId)}`),
  createSegmentationJob: (config: SegmentationConfig) =>
    requestJson<SegmentationJob>('/api/segmentation/jobs', {
      method: 'POST',
      body: JSON.stringify(config),
    }),
  getJob: (jobId: string) =>
    requestJson<SegmentationJob>(`/api/jobs/${encodeURIComponent(jobId)}`),
  cancelJob: (jobId: string) =>
    requestJson<SegmentationJob>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    }),
  getSlideSegmentation: (slideId: string) =>
    requestJson<NucleusInstance[]>(`/api/slides/${encodeURIComponent(slideId)}/segmentation`),

  // Reconciliation
  createReconciliationJob: (payload: {
    slideId: string;
    strategy: ReconciliationResult['strategy'];
    thresholds: ReconciliationResult['thresholds'];
  }) =>
    requestJson<SegmentationJob>('/api/reconciliation/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getReconciliation: (reconciliationId: string) =>
    requestJson<ReconciliationResult>(`/api/reconciliation/${encodeURIComponent(reconciliationId)}`),
  getReconciliationCandidates: (reconciliationId: string) =>
    requestJson<CandidateAssociation[]>(
      `/api/reconciliation/${encodeURIComponent(reconciliationId)}/candidates`
    ),
  getReconciliationInstances: (reconciliationId: string) =>
    requestJson<NucleusInstance[]>(
      `/api/reconciliation/${encodeURIComponent(reconciliationId)}/instances`
    ),

  // Boundaries
  getBoundaries: (slideId: string) =>
    requestJson<BoundaryRecord[]>(`/api/boundaries/${encodeURIComponent(slideId)}`),
  getBoundaryInstance: (instanceId: string) =>
    requestJson<BoundaryRecord>(`/api/boundaries/instances/${encodeURIComponent(instanceId)}`),

  // Uncertainty
  getUncertainty: (slideId: string) =>
    requestJson<UncertaintySummary>(`/api/uncertainty/${encodeURIComponent(slideId)}`),
  getUncertaintyInstance: (instanceId: string) =>
    requestJson<NucleusInstance>(`/api/uncertainty/instances/${encodeURIComponent(instanceId)}`),
  getCalibration: (experimentId: string) =>
    requestJson<UncertaintySummary>(
      `/api/uncertainty/calibration/${encodeURIComponent(experimentId)}`
    ),

  // Experiments
  createExperiment: (payload: { name: string; description: string; config: ExperimentConfiguration }) =>
    requestJson<Experiment>('/api/experiments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getExperiments: () => requestJson<Experiment[]>('/api/experiments'),
  getExperiment: (experimentId: string) =>
    requestJson<Experiment>(`/api/experiments/${encodeURIComponent(experimentId)}`),
  runExperiment: (experimentId: string) =>
    requestJson<SegmentationJob>(`/api/experiments/${encodeURIComponent(experimentId)}/run`, {
      method: 'POST',
    }),
  getExperimentMetrics: (experimentId: string) =>
    requestJson<ExperimentMetrics>(
      `/api/experiments/${encodeURIComponent(experimentId)}/metrics`
    ),
  getExperimentResults: (experimentId: string) =>
    requestJson<Experiment>(`/api/experiments/${encodeURIComponent(experimentId)}/results`),

  // Exports
  createExport: (payload: {
    experimentId: string | null;
    slideId: string | null;
    artifactType: ExportArtifact['artifactType'];
    format: ExportArtifact['format'];
  }) =>
    requestJson<ExportArtifact>('/api/exports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getExport: (exportId: string) =>
    requestJson<ExportArtifact>(`/api/exports/${encodeURIComponent(exportId)}`),
  getExportDownloadUrl: (exportId: string) =>
    buildUrl(`/api/exports/${encodeURIComponent(exportId)}/download`),
};
