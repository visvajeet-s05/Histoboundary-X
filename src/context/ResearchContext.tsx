import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  apiClient,
  createDisconnectedStatus,
  getApiBaseUrl,
  setApiBaseUrl,
} from '../services/apiClient';
import {
  reconcileWithPythonBackend,
  runLiveSlideAnalysis,
  type LiveAnalysisProgress,
} from '../services/histoEngine';
import type {
  ActivityEntry,
  AdjudicationDecision,
  AdjudicationRecord,
  BoundaryRecord,
  CandidateAssociation,
  Dataset,
  Experiment,
  ExportArtifact,
  ManualAnnotation,
  ModuleId,
  NucleusInstance,
  PresencePeer,
  ReconciliationResult,
  RoiSelection,
  SegmentationJob,
  SegmentationModel,
  Slide,
  SlideAnalysisArtifacts,
  SlideAnalysisSummary,
  SlideBookmark,
  SlideEditHistoryMeta,
  StainChannel,
  SystemStatus,
  Tile,
  ToastNotification,
  UncertaintySummary,
} from '../types/research';

export interface ReconciliationParams {
  strategy: ReconciliationResult['strategy'];
  minScoreAccept: number;
  minScoreReview: number;
  maxCentroidDistPx: number;
  minBoundaryCompat: number;
  preventAdjacentMerge: boolean;
}

export const DEFAULT_RECON_PARAMS: ReconciliationParams = {
  strategy: 'constrained_bipartite',
  minScoreAccept: 0.68,
  minScoreReview: 0.4,
  maxCentroidDistPx: 32,
  minBoundaryCompat: 0.45,
  preventAdjacentMerge: true,
};

interface ResearchContextValue {
  activeModule: ModuleId;
  setActiveModule: (module: ModuleId) => void;

  // Backend connection & live SSE status
  systemStatus: SystemStatus;
  sseConnected: boolean;
  checkingConnection: boolean;
  refreshConnection: (overrideUrl?: string) => Promise<void>;
  backendModalOpen: boolean;
  setBackendModalOpen: (open: boolean) => void;

  // Theme & global overlays
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  jobsDrawerOpen: boolean;
  setJobsDrawerOpen: (open: boolean) => void;

  // Legacy flag (always false in live realtime mode)
  demoMode: boolean;
  setDemoMode: (enabled: boolean) => void;

  // Slides & datasets
  slides: Slide[];
  datasets: Dataset[];
  activeSlideId: string | null;
  setActiveSlideId: (slideId: string | null) => void;
  activeSlide: Slide | null;
  artifactSummaries: Record<string, SlideAnalysisSummary>;
  addLocalSlide: (slide: Slide) => void;
  addBackendSlide: (slide: Slide) => void;
  uploadSlideFile: (
    file: File,
    opts?: { organ?: string | null; magnification?: number | null; micronsPerPixel?: number | null }
  ) => Promise<Slide>;
  deleteSlide: (slideId: string) => Promise<void>;

  // Shared tiling, segmentation, reconciliation params & stain channel
  tileSize: number;
  setTileSize: (size: number) => void;
  overlapPx: number;
  setOverlapPx: (px: number) => void;
  detectionThreshold: number;
  setDetectionThreshold: (v: number) => void;
  minNucleusAreaPx: number;
  setMinNucleusAreaPx: (v: number) => void;
  stainChannel: StainChannel;
  setStainChannel: (c: StainChannel) => void;
  stainBlend: number;
  setStainBlend: (v: number) => void;
  stainNormalization: 'none' | 'macenko' | 'reinhard';
  setStainNormalization: (v: 'none' | 'macenko' | 'reinhard') => void;
  reconciliationParams: ReconciliationParams;
  setReconciliationParams: (params: ReconciliationParams) => void;
  activeRoi: RoiSelection | null;
  setActiveRoi: (roi: RoiSelection | null) => void;
  models: SegmentationModel[];

  // Live analysis orchestration
  analyzingSlideId: string | null;
  analysisProgress: LiveAnalysisProgress | null;
  analysisError: string | null;
  runAnalysisForSlide: (
    slideId?: string,
    overrides?: {
      tileSize?: number;
      overlapPx?: number;
      detectionThreshold?: number;
      minNucleusAreaPx?: number;
      stainNormalization?: 'none' | 'macenko' | 'reinhard';
    }
  ) => Promise<SlideAnalysisArtifacts | null>;
  rerunReconciliation: (overrideParams?: ReconciliationParams) => Promise<void>;

  // Active slide artifacts (live computed & persisted on server)
  activeArtifacts: {
    tiles: Tile[];
    instances: NucleusInstance[];
    candidates: CandidateAssociation[];
    reconciliation: ReconciliationResult | null;
    boundaries: BoundaryRecord[];
    uncertainty: UncertaintySummary | null;
    engine?: string;
    analyzedAt?: string;
    durationMs?: number;
    localDetections?: SlideAnalysisArtifacts['localDetections'];
    skippedBackgroundTiles?: number;
  };
  selectedInstanceId: string | null;
  setSelectedInstanceId: (id: string | null) => void;

  // Interactive nucleus curation & server undo/redo
  editHistoryBySlide: Record<string, SlideEditHistoryMeta>;
  updateSlideInstances: (
    slideId: string,
    instances: NucleusInstance[],
    action: 'add' | 'delete' | 'split' | 'merge' | 'classify' | 'import_geojson',
    summary: string
  ) => Promise<void>;
  undoSlideEdit: (slideId: string) => Promise<void>;
  redoSlideEdit: (slideId: string) => Promise<void>;

  // Multi-slide batch runner
  batchAnalyzing: boolean;
  batchProgress: { current: number; total: number; slideName: string } | null;
  runBatchAnalysis: () => Promise<void>;

  // Live presence & instant toast notifications
  sessionId: string;
  presence: PresencePeer[];
  toasts: ToastNotification[];
  pushToast: (toast: Omit<ToastNotification, 'id'>) => void;
  dismissToast: (id: string) => void;

  // Manual review adjudications (server-persisted)
  adjudications: Record<string, AdjudicationRecord>;
  saveAdjudication: (
    instanceId: string,
    slideId: string,
    decision: AdjudicationDecision,
    note: string,
    isDemo: boolean
  ) => void;
  clearAdjudication: (instanceId: string) => void;

  // Manual annotations & slide bookmark pins (server-persisted)
  annotations: ManualAnnotation[];
  addAnnotation: (annotation: ManualAnnotation) => void;
  deleteAnnotation: (id: string) => void;
  bookmarks: SlideBookmark[];
  addBookmark: (bookmark: SlideBookmark) => void;
  deleteBookmark: (id: string) => void;

  // Tracked multi-slide / batch jobs
  jobs: SegmentationJob[];
  trackJob: (job: SegmentationJob) => void;
  removeJob: (jobId: string) => void;

  // Experiments & exports (server-persisted)
  experiments: Experiment[];
  addExperiment: (experiment: Experiment) => void;
  deleteCustomExperiment: (experimentId: string) => void;
  updateExperiment: (experimentId: string, patch: Partial<Experiment>) => void;
  exportsList: ExportArtifact[];
  addExportArtifact: (artifact: ExportArtifact) => void;
  activities: ActivityEntry[];
  addActivity: (entry: ActivityEntry) => void;
  clearLocalWorkspace: () => void;
}

const ResearchContext = createContext<ResearchContextValue | null>(null);

const STORAGE_KEY_API = 'hbx_fastapi_url';
const STORAGE_KEY_RECON_PARAMS = 'hbx_recon_params';
const STORAGE_KEY_THEME = 'hbx_theme';

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const STATIC_REFERENCE_DATASETS: Dataset[] = [
  {
    id: 'local-archive',
    name: 'Local H&E Brightfield Archive',
    source: 'Bundled microscopy images (/src/assets/images)',
    licenseStatus: 'verified',
    installed: true,
    imageCount: 3,
    imageType: 'RGB H&E JPEG ROIs',
    annotationAvailability: 'Live unsupervised H&E deconvolution + manual contours',
    splits: ['test'],
    registeredAt: null,
    status: 'ready',
    isDemo: false,
    notes: 'Automatically indexed on the Express server with SHA-256 checksums.',
  },
  {
    id: 'uploaded',
    name: 'User Uploaded Slides',
    source: 'Local uploads (/data/slides)',
    licenseStatus: 'verified',
    installed: true,
    imageCount: null,
    imageType: 'PNG / JPEG / TIFF / SVS / NDPI',
    annotationAvailability: 'Manual adjudication & GeoJSON annotations',
    splits: ['test'],
    registeredAt: null,
    status: 'ready',
    isDemo: false,
    notes: 'Uploaded slides persist on the server and run live analysis immediately.',
  },
  {
    id: 'pannuke',
    name: 'PanNuke Benchmark (External)',
    source: 'Warwick TIA Centre',
    licenseStatus: 'not_installed',
    installed: false,
    imageCount: null,
    imageType: '256×256 H&E patches',
    annotationAvailability: 'Requires external download + PyTorch FastAPI worker',
    splits: ['train', 'validation', 'test'],
    registeredAt: null,
    status: 'not_installed',
    isDemo: false,
    notes: 'Mount on an external Python FastAPI GPU server for labeled Dice/AJI+/PQ runs.',
  },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file bytes.'));
    reader.readAsDataURL(file);
  });
}

export function ResearchProvider({ children }: { children: React.ReactNode }) {
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [backendModalOpen, setBackendModalOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [jobsDrawerOpen, setJobsDrawerOpen] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_THEME);
      if (saved === 'light' || saved === 'dark') return saved;
      return 'dark';
    } catch {
      return 'dark';
    }
  });

  const [systemStatus, setSystemStatus] = useState<SystemStatus>(() =>
    createDisconnectedStatus('/api', 'Connecting to live compute engine...')
  );

  const [slides, setSlides] = useState<Slide[]>([]);
  const [models, setModels] = useState<SegmentationModel[]>([]);
  const [artifactSummaries, setArtifactSummaries] = useState<Record<string, SlideAnalysisSummary>>({});
  const [artifactsBySlide, setArtifactsBySlide] = useState<Record<string, SlideAnalysisArtifacts>>({});
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [adjudications, setAdjudications] = useState<Record<string, AdjudicationRecord>>({});
  const [annotations, setAnnotations] = useState<ManualAnnotation[]>([]);
  const [bookmarks, setBookmarks] = useState<SlideBookmark[]>([]);
  const [jobs, setJobs] = useState<SegmentationJob[]>([]);
  const [exportsList, setExportsList] = useState<ExportArtifact[]>([]);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);

  const [reconciliationParams, setReconciliationParamsState] = useState<ReconciliationParams>(() =>
    readJsonStorage<ReconciliationParams>(STORAGE_KEY_RECON_PARAMS, DEFAULT_RECON_PARAMS)
  );

  const [activeSlideId, setActiveSlideId] = useState<string | null>(null);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [activeRoi, setActiveRoi] = useState<RoiSelection | null>(null);
  const [tileSize, setTileSize] = useState<number>(448);
  const [overlapPx, setOverlapPx] = useState<number>(64);
  const [detectionThreshold, setDetectionThreshold] = useState<number>(0.5);
  const [minNucleusAreaPx, setMinNucleusAreaPx] = useState<number>(45);
  const [stainChannel, setStainChannel] = useState<StainChannel>('he');
  const [stainBlend, setStainBlend] = useState<number>(50);
  const [stainNormalization, setStainNormalization] = useState<'none' | 'macenko' | 'reinhard'>('none');

  const [sessionId] = useState<string>(() => {
    try {
      const existing = sessionStorage.getItem('hbx_session_id');
      if (existing && /^[a-zA-Z0-9_-]+$/.test(existing)) return existing;
      const created = `sess-${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem('hbx_session_id', created);
      return created;
    } catch {
      return `sess-${Math.random().toString(36).slice(2, 8)}`;
    }
  });
  const [presence, setPresence] = useState<PresencePeer[]>([]);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const [editHistoryBySlide, setEditHistoryBySlide] = useState<Record<string, SlideEditHistoryMeta>>({});
  const [batchAnalyzing, setBatchAnalyzing] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; slideName: string } | null>(null);

  const pushToast = useCallback((toast: Omit<ToastNotification, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const [analyzingSlideId, setAnalyzingSlideId] = useState<string | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState<LiveAnalysisProgress | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const autoAnalyzedRef = useRef<Set<string>>(new Set());
  const bootstrappedRef = useRef(false);

  // Sync dark theme class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(STORAGE_KEY_THEME, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable) return;
      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
        setShortcutsOpen(false);
        setJobsDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setReconciliationParams = useCallback((params: ReconciliationParams) => {
    setReconciliationParamsState(params);
    try {
      localStorage.setItem(STORAGE_KEY_RECON_PARAMS, JSON.stringify(params));
    } catch {
      // ignore
    }
  }, []);

  // Load workspace bootstrap from real Express server
  const refreshConnection = useCallback(async (overrideUrl?: string) => {
    setCheckingConnection(true);
    try {
      if (overrideUrl !== undefined) {
        setApiBaseUrl(overrideUrl);
        try {
          localStorage.setItem(STORAGE_KEY_API, overrideUrl.trim());
        } catch {
          // ignore
        }
      }

      const [bootResp, modelsResp] = await Promise.allSettled([
        fetch('/api/bootstrap'),
        fetch('/api/models'),
      ]);

      if (bootResp.status === 'fulfilled' && bootResp.value.ok) {
        const boot = (await bootResp.value.json()) as {
          status: SystemStatus;
          slides: Slide[];
          artifactSummaries: Record<string, SlideAnalysisSummary>;
          experiments: Experiment[];
          adjudications: Record<string, AdjudicationRecord>;
          annotations: ManualAnnotation[];
          bookmarks: SlideBookmark[];
          jobs: SegmentationJob[];
          exportsList: ExportArtifact[];
          activities: ActivityEntry[];
          presence?: PresencePeer[];
          editHistoryBySlide?: Record<string, SlideEditHistoryMeta>;
        };
        setSystemStatus(boot.status);
        setSlides(boot.slides);
        setArtifactSummaries(boot.artifactSummaries || {});
        setExperiments(boot.experiments || []);
        setAdjudications(boot.adjudications || {});
        setAnnotations(boot.annotations || []);
        setBookmarks(boot.bookmarks || []);
        setJobs(boot.jobs || []);
        setExportsList(boot.exportsList || []);
        setActivities(boot.activities || []);
        if (Array.isArray(boot.presence)) setPresence(boot.presence);
        if (boot.editHistoryBySlide) setEditHistoryBySlide(boot.editHistoryBySlide);
        setActiveSlideId((prev) => {
          if (prev && boot.slides.some((s) => s.id === prev)) return prev;
          return boot.slides[0]?.id ?? null;
        });
        bootstrappedRef.current = true;
      } else {
        const fallbackUrl = getApiBaseUrl();
        if (fallbackUrl) {
          const extStatus = await apiClient.getSystemStatus();
          setSystemStatus(extStatus);
        } else {
          setSystemStatus(createDisconnectedStatus('/api', 'Unable to reach live workspace server.'));
        }
      }

      if (modelsResp.status === 'fulfilled' && modelsResp.value.ok) {
        setModels((await modelsResp.value.json()) as SegmentationModel[]);
      }
    } finally {
      setCheckingConnection(false);
    }
  }, []);

  useEffect(() => {
    try {
      const savedUrl = localStorage.getItem(STORAGE_KEY_API);
      if (savedUrl && !getApiBaseUrl()) {
        setApiBaseUrl(savedUrl);
      }
    } catch {
      // ignore
    }
    void refreshConnection();
  }, [refreshConnection]);

  // Live SSE Event Stream subscription
  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      es = new EventSource(`/api/events?sessionId=${encodeURIComponent(sessionId)}`);

      es.addEventListener('connected', (e) => {
        if (!unmounted) {
          setSseConnected(true);
          try {
            const payload = JSON.parse((e as MessageEvent).data) as { presence?: PresencePeer[] };
            if (Array.isArray(payload.presence)) setPresence(payload.presence);
          } catch {
            // ignore
          }
        }
      });

      es.addEventListener('presence:update', (e) => {
        try {
          const list = JSON.parse((e as MessageEvent).data) as PresencePeer[];
          if (Array.isArray(list)) setPresence(list);
        } catch {
          // ignore
        }
      });

      es.addEventListener('instances:updated', (e) => {
        try {
          const payload = JSON.parse((e as MessageEvent).data) as {
            slideId: string;
            instances: NucleusInstance[];
            history?: SlideEditHistoryMeta;
          };
          setArtifactsBySlide((prev) => {
            const existing = prev[payload.slideId];
            if (!existing) return prev;
            return {
              ...prev,
              [payload.slideId]: {
                ...existing,
                instances: payload.instances,
                reconciliation: existing.reconciliation
                  ? { ...existing.reconciliation, totalGlobalInstances: payload.instances.length }
                  : null,
              },
            };
          });
          if (payload.history) {
            setEditHistoryBySlide((prev) => ({ ...prev, [payload.slideId]: payload.history! }));
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('slide:created', (e) => {
        const slide = JSON.parse((e as MessageEvent).data) as Slide;
        setSlides((prev) => (prev.some((s) => s.id === slide.id) ? prev : [slide, ...prev]));
      });

      es.addEventListener('slide:updated', (e) => {
        const slide = JSON.parse((e as MessageEvent).data) as Slide;
        setSlides((prev) => prev.map((s) => (s.id === slide.id ? slide : s)));
      });

      es.addEventListener('slide:deleted', (e) => {
        const { id } = JSON.parse((e as MessageEvent).data) as { id: string };
        setSlides((prev) => prev.filter((s) => s.id !== id));
        setArtifactsBySlide((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      });

      es.addEventListener('artifacts:updated', (e) => {
        const { slideId, summary } = JSON.parse((e as MessageEvent).data) as {
          slideId: string;
          summary: SlideAnalysisSummary;
        };
        setArtifactSummaries((prev) => ({ ...prev, [slideId]: summary }));
      });

      es.addEventListener('job:updated', (e) => {
        const job = JSON.parse((e as MessageEvent).data) as SegmentationJob;
        setJobs((prev) => {
          const idx = prev.findIndex((j) => j.jobId === job.jobId);
          if (idx === -1) return [job, ...prev].slice(0, 40);
          const next = [...prev];
          next[idx] = job;
          return next;
        });
      });

      es.addEventListener('job:deleted', (e) => {
        const { jobId } = JSON.parse((e as MessageEvent).data) as { jobId: string };
        setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
      });

      es.addEventListener('adjudication:saved', (e) => {
        const rec = JSON.parse((e as MessageEvent).data) as AdjudicationRecord;
        setAdjudications((prev) => ({ ...prev, [rec.instanceId]: rec }));
      });

      es.addEventListener('adjudication:deleted', (e) => {
        const { instanceId } = JSON.parse((e as MessageEvent).data) as { instanceId: string };
        setAdjudications((prev) => {
          const next = { ...prev };
          delete next[instanceId];
          return next;
        });
      });

      es.addEventListener('annotation:created', (e) => {
        const ann = JSON.parse((e as MessageEvent).data) as ManualAnnotation;
        setAnnotations((prev) => (prev.some((a) => a.id === ann.id) ? prev : [ann, ...prev]));
      });

      es.addEventListener('annotation:deleted', (e) => {
        const { id } = JSON.parse((e as MessageEvent).data) as { id: string };
        setAnnotations((prev) => prev.filter((a) => a.id !== id));
      });

      es.addEventListener('bookmark:created', (e) => {
        const pin = JSON.parse((e as MessageEvent).data) as SlideBookmark;
        setBookmarks((prev) => (prev.some((b) => b.id === pin.id) ? prev : [pin, ...prev]));
      });

      es.addEventListener('bookmark:deleted', (e) => {
        const { id } = JSON.parse((e as MessageEvent).data) as { id: string };
        setBookmarks((prev) => prev.filter((b) => b.id !== id));
      });

      es.addEventListener('experiment:created', (e) => {
        const exp = JSON.parse((e as MessageEvent).data) as Experiment;
        setExperiments((prev) =>
          prev.some((x) => x.experimentId === exp.experimentId) ? prev : [exp, ...prev]
        );
      });

      es.addEventListener('experiment:updated', (e) => {
        const exp = JSON.parse((e as MessageEvent).data) as Experiment;
        setExperiments((prev) =>
          prev.map((x) => (x.experimentId === exp.experimentId ? exp : x))
        );
      });

      es.addEventListener('experiment:deleted', (e) => {
        const { experimentId } = JSON.parse((e as MessageEvent).data) as { experimentId: string };
        setExperiments((prev) => prev.filter((x) => x.experimentId !== experimentId));
      });

      es.addEventListener('export:created', (e) => {
        const exp = JSON.parse((e as MessageEvent).data) as ExportArtifact;
        setExportsList((prev) =>
          prev.some((x) => x.exportId === exp.exportId) ? prev : [exp, ...prev]
        );
      });

      es.addEventListener('activity:created', (e) => {
        const act = JSON.parse((e as MessageEvent).data) as ActivityEntry;
        setActivities((prev) => (prev.some((a) => a.id === act.id) ? prev : [act, ...prev]).slice(0, 200));
      });

      es.onerror = () => {
        if (!unmounted) {
          setSseConnected(false);
          es?.close();
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      unmounted = true;
      setSseConnected(false);
      es?.close();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
    };
  }, []);

  // Fetch cached full artifacts from server when switching activeSlideId
  useEffect(() => {
    if (!activeSlideId || artifactsBySlide[activeSlideId]) return;
    if (!artifactSummaries[activeSlideId]) return;
    let cancelled = false;
    void fetch(`/api/slides/${encodeURIComponent(activeSlideId)}/artifacts`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: SlideAnalysisArtifacts | null) => {
        if (!cancelled && data && data.slideId === activeSlideId) {
          setArtifactsBySlide((prev) => ({ ...prev, [activeSlideId]: data }));
        }
      })
      .catch(() => {
        // ignore fetch failure
      });
    return () => {
      cancelled = true;
    };
  }, [activeSlideId, artifactSummaries, artifactsBySlide]);

  useEffect(() => {
    if (activeRoi && activeRoi.slideId !== activeSlideId) {
      setActiveRoi(null);
    }
  }, [activeSlideId, activeRoi]);

  const activeSlide = useMemo(
    () => slides.find((s) => s.id === activeSlideId) ?? null,
    [slides, activeSlideId]
  );

  const runAnalysisForSlide = useCallback(
    async (
      targetSlideId?: string,
      overrides?: {
        tileSize?: number;
        overlapPx?: number;
        detectionThreshold?: number;
        minNucleusAreaPx?: number;
        stainNormalization?: 'none' | 'macenko' | 'reinhard';
      }
    ): Promise<SlideAnalysisArtifacts | null> => {
      const id = targetSlideId ?? activeSlideId;
      const slide = slides.find((s) => s.id === id);
      if (!slide || !slide.imageUrl) {
        setAnalysisError('Selected slide has no RGB image pixels available for live H&E analysis.');
        return null;
      }

      setAnalyzingSlideId(slide.id);
      setAnalysisError(null);
      const jobId = `job-live-${Date.now()}`;
      const startedIso = new Date().toISOString();

      const pushJob = (patch: Partial<SegmentationJob>) => {
        const job: SegmentationJob = {
          jobId,
          type: 'segmentation',
          slideId: slide.id,
          experimentId: null,
          status: 'running',
          stage: 'Initializing live H&E engine...',
          progressPct: 0,
          completedUnits: 0,
          totalUnits: null,
          startedAt: startedIso,
          endedAt: null,
          errorMessage: null,
          ...patch,
        };
        setJobs((prev) => {
          const idx = prev.findIndex((j) => j.jobId === jobId);
          if (idx === -1) return [job, ...prev].slice(0, 40);
          const next = [...prev];
          next[idx] = job;
          return next;
        });
        void fetch('/api/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(job),
        }).catch(() => {});
      };

      pushJob({ status: 'running', progressPct: 4, stage: `Loading ${slide.displayName}...` });

      try {
        const result = await runLiveSlideAnalysis({
          slide,
          tileSize: overrides?.tileSize ?? tileSize,
          overlapPx: overrides?.overlapPx ?? overlapPx,
          detectionThreshold: overrides?.detectionThreshold ?? detectionThreshold,
          minNucleusAreaPx: overrides?.minNucleusAreaPx ?? minNucleusAreaPx,
          stainNormalization: overrides?.stainNormalization ?? stainNormalization,
          reconParams: reconciliationParams,
          onProgress: (p) => {
            setAnalysisProgress(p);
            if (p.progressPct === 100 || p.progressPct % 20 === 0 || p.completedUnits === p.totalUnits) {
              pushJob({
                status: p.progressPct >= 100 ? 'completed' : 'running',
                stage: p.stage,
                progressPct: p.progressPct,
                completedUnits: p.completedUnits,
                totalUnits: p.totalUnits,
                endedAt: p.progressPct >= 100 ? new Date().toISOString() : null,
              });
            }
          },
        });

        setArtifactsBySlide((prev) => ({ ...prev, [slide.id]: result }));
        await fetch(`/api/slides/${encodeURIComponent(slide.id)}/artifacts`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(result),
        });

        pushJob({
          status: 'completed',
          stage: `Complete · ${result.reconciliation?.totalGlobalInstances ?? 0} nuclei reconciled in ${result.durationMs} ms`,
          progressPct: 100,
          completedUnits: result.tiles.length,
          totalUnits: result.tiles.length,
          endedAt: new Date().toISOString(),
        });

        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Live analysis failed.';
        setAnalysisError(msg);
        pushJob({
          status: 'failed',
          stage: 'Failed',
          errorMessage: msg,
          endedAt: new Date().toISOString(),
        });
        return null;
      } finally {
        setAnalyzingSlideId(null);
      }
    },
    [activeSlideId, slides, tileSize, overlapPx, detectionThreshold, minNucleusAreaPx, stainNormalization, reconciliationParams]
  );

  // Presence heartbeat whenever active view changes
  useEffect(() => {
    if (!sseConnected) return;
    void fetch('/api/presence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        activeModule,
        activeSlideId,
      }),
    }).catch(() => {});
  }, [sseConnected, sessionId, activeModule, activeSlideId]);

  const updateSlideInstances = useCallback(
    async (
      slideId: string,
      instances: NucleusInstance[],
      action: 'add' | 'delete' | 'split' | 'merge' | 'classify' | 'import_geojson',
      summary: string
    ) => {
      const resp = await fetch(`/api/slides/${encodeURIComponent(slideId)}/instances`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instances,
          action,
          summary,
          author: `Reviewer-${sessionId.slice(-4).toUpperCase()}`,
        }),
      });
      if (!resp.ok) {
        pushToast({ tone: 'red', title: 'Edit failed', message: `Server returned HTTP ${resp.status}.` });
        return;
      }
      const data = (await resp.json()) as {
        instances: NucleusInstance[];
        history: SlideEditHistoryMeta;
        summary: SlideAnalysisSummary;
      };
      setArtifactsBySlide((prev) => {
        const cur = prev[slideId];
        if (!cur) return prev;
        return {
          ...prev,
          [slideId]: {
            ...cur,
            instances: data.instances,
            reconciliation: cur.reconciliation
              ? { ...cur.reconciliation, totalGlobalInstances: data.instances.length }
              : null,
          },
        };
      });
      setEditHistoryBySlide((prev) => ({ ...prev, [slideId]: data.history }));
      setArtifactSummaries((prev) => ({ ...prev, [slideId]: data.summary }));
      pushToast({ tone: 'teal', title: 'Nucleus edit saved', message: summary });
    },
    [sessionId, pushToast]
  );

  const undoSlideEdit = useCallback(async (slideId: string) => {
    const resp = await fetch(`/api/slides/${encodeURIComponent(slideId)}/instances/undo`, {
      method: 'POST',
    });
    if (!resp.ok) return;
    const data = (await resp.json()) as {
      instances: NucleusInstance[];
      history: SlideEditHistoryMeta;
      summary: SlideAnalysisSummary;
    };
    setArtifactsBySlide((prev) => {
      const cur = prev[slideId];
      if (!cur) return prev;
      return { ...prev, [slideId]: { ...cur, instances: data.instances } };
    });
    setEditHistoryBySlide((prev) => ({ ...prev, [slideId]: data.history }));
    setArtifactSummaries((prev) => ({ ...prev, [slideId]: data.summary }));
    pushToast({ tone: 'info', title: 'Undid last edit', message: `${data.instances.length} nuclei restored.` });
  }, [pushToast]);

  const redoSlideEdit = useCallback(async (slideId: string) => {
    const resp = await fetch(`/api/slides/${encodeURIComponent(slideId)}/instances/redo`, {
      method: 'POST',
    });
    if (!resp.ok) return;
    const data = (await resp.json()) as {
      instances: NucleusInstance[];
      history: SlideEditHistoryMeta;
      summary: SlideAnalysisSummary;
    };
    setArtifactsBySlide((prev) => {
      const cur = prev[slideId];
      if (!cur) return prev;
      return { ...prev, [slideId]: { ...cur, instances: data.instances } };
    });
    setEditHistoryBySlide((prev) => ({ ...prev, [slideId]: data.history }));
    setArtifactSummaries((prev) => ({ ...prev, [slideId]: data.summary }));
    pushToast({ tone: 'info', title: 'Redid edit', message: `${data.instances.length} nuclei applied.` });
  }, [pushToast]);

  const runBatchAnalysis = useCallback(async () => {
    const targets = slides.filter((s) => Boolean(s.imageUrl));
    if (targets.length === 0 || batchAnalyzing) return;
    setBatchAnalyzing(true);
    let completed = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const s = targets[i];
        setBatchProgress({ current: i + 1, total: targets.length, slideName: s.displayName });
        const res = await runAnalysisForSlide(s.id);
        if (res) completed += 1;
      }
      pushToast({
        tone: 'teal',
        title: 'Batch analysis complete',
        message: `${completed}/${targets.length} slides analyzed and reconciled live.`,
      });
    } finally {
      setBatchAnalyzing(false);
      setBatchProgress(null);
    }
  }, [slides, batchAnalyzing, runAnalysisForSlide, pushToast]);

  // Automatically analyze the active slide once on initial boot if not yet analyzed
  useEffect(() => {
    if (!bootstrappedRef.current || !activeSlide || analyzingSlideId) return;
    if (!activeSlide.imageUrl) return;
    if (artifactsBySlide[activeSlide.id] || artifactSummaries[activeSlide.id]) return;
    if (autoAnalyzedRef.current.has(activeSlide.id)) return;
    autoAnalyzedRef.current.add(activeSlide.id);
    void runAnalysisForSlide(activeSlide.id);
  }, [activeSlide, analyzingSlideId, artifactsBySlide, artifactSummaries, runAnalysisForSlide]);

  const rerunReconciliation = useCallback(
    async (overrideParams?: ReconciliationParams) => {
      if (!activeSlideId || !activeSlide) return;
      const paramsToUse = overrideParams ?? reconciliationParams;
      if (overrideParams) setReconciliationParams(overrideParams);

      const current = artifactsBySlide[activeSlideId];
      if (!current || !current.localDetections || current.localDetections.length === 0) {
        await runAnalysisForSlide(activeSlideId);
        return;
      }

      setAnalyzingSlideId(activeSlideId);
      setAnalysisError(null);
      setAnalysisProgress({
        stage: `Re-running Python reconciler (${paramsToUse.strategy})...`,
        progressPct: 55,
        completedUnits: 1,
        totalUnits: 2,
        nucleiSoFar: current.localDetections.length,
      });

      try {
        const rawMap = new Map(
          current.instances.map((inst) => {
            const det = current.localDetections.find((d) => d.local_instance_id === inst.localInstanceId);
            return [
              inst.localInstanceId,
              {
                tileId: inst.originTileIds[0] ?? 'T-00-00',
                centroid: inst.centroid,
                rawContour: inst.rawContour,
                areaPx: inst.areaPx,
                perimeterPx: inst.perimeterPx ?? 24,
                circularity: inst.circularity ?? 0.85,
                segU: inst.segmentationUncertainty ?? 0.12,
                bndU: inst.boundaryUncertainty ?? 0.14,
                touchesBorder: det?.touches_tile_border ?? inst.crossesTileSeam,
              },
            ];
          })
        );

        const rec = await reconcileWithPythonBackend(activeSlideId, current.localDetections, rawMap, paramsToUse);
        const updated: SlideAnalysisArtifacts = {
          ...current,
          engine: `Ruifrok–Johnston H&E Deconvolution + ${rec.engine}`,
          analyzedAt: new Date().toISOString(),
          durationMs: Math.round(rec.runtimeMs),
          instances: rec.instances,
          candidates: rec.candidates,
          reconciliation: rec.reconciliation,
          boundaries: rec.boundaries,
          uncertainty: rec.uncertainty,
        };
        setArtifactsBySlide((prev) => ({ ...prev, [activeSlideId]: updated }));
        await fetch(`/api/slides/${encodeURIComponent(activeSlideId)}/artifacts`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updated),
        });
        setAnalysisProgress({
          stage: `Reconciled ${rec.reconciliation.totalGlobalInstances} global nuclei in ${rec.runtimeMs} ms`,
          progressPct: 100,
          completedUnits: 2,
          totalUnits: 2,
          nucleiSoFar: rec.reconciliation.totalGlobalInstances,
        });
      } catch (err) {
        setAnalysisError(err instanceof Error ? err.message : 'Python reconciliation failed.');
      } finally {
        setAnalyzingSlideId(null);
      }
    },
    [activeSlideId, activeSlide, reconciliationParams, setReconciliationParams, artifactsBySlide, runAnalysisForSlide]
  );

  const uploadSlideFile = useCallback(
    async (
      file: File,
      opts?: { organ?: string | null; magnification?: number | null; micronsPerPixel?: number | null }
    ): Promise<Slide> => {
      const contentBase64 = await fileToBase64(file);
      const resp = await fetch('/api/slides/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          contentBase64,
          organ: opts?.organ ?? null,
          magnification: opts?.magnification ?? null,
          micronsPerPixel: opts?.micronsPerPixel ?? null,
        }),
      });
      if (!resp.ok) {
        let msg = `Upload failed (${resp.status})`;
        try {
          const j = (await resp.json()) as { detail?: string };
          if (j.detail) msg = j.detail;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const created = (await resp.json()) as Slide;
      setSlides((prev) => (prev.some((s) => s.id === created.id) ? prev : [created, ...prev]));
      setActiveSlideId(created.id);
      return created;
    },
    []
  );

  const deleteSlide = useCallback(async (slideId: string) => {
    const resp = await fetch(`/api/slides/${encodeURIComponent(slideId)}`, { method: 'DELETE' });
    if (!resp.ok) throw new Error('Failed to remove slide.');
    setSlides((prev) => prev.filter((s) => s.id !== slideId));
  }, []);

  const addLocalSlide = useCallback((slide: Slide) => {
    setSlides((prev) => (prev.some((s) => s.id === slide.id) ? prev : [slide, ...prev]));
    setActiveSlideId(slide.id);
  }, []);

  const addBackendSlide = useCallback((slide: Slide) => {
    setSlides((prev) => (prev.some((s) => s.id === slide.id) ? prev : [slide, ...prev]));
    setActiveSlideId(slide.id);
  }, []);

  const saveAdjudication = useCallback(
    (
      instanceId: string,
      slideId: string,
      decision: AdjudicationDecision,
      note: string,
      _isDemo: boolean
    ) => {
      const record: AdjudicationRecord = {
        instanceId,
        slideId,
        decision,
        note: note.trim(),
        reviewedAt: new Date().toISOString(),
        isDemo: false,
      };
      setAdjudications((prev) => ({ ...prev, [instanceId]: record }));
      void fetch(`/api/adjudications/${encodeURIComponent(instanceId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record),
      }).catch(() => {});
    },
    []
  );

  const clearAdjudication = useCallback((instanceId: string) => {
    setAdjudications((prev) => {
      const next = { ...prev };
      delete next[instanceId];
      return next;
    });
    void fetch(`/api/adjudications/${encodeURIComponent(instanceId)}`, {
      method: 'DELETE',
    }).catch(() => {});
  }, []);

  const addAnnotation = useCallback((annotation: ManualAnnotation) => {
    setAnnotations((prev) => [annotation, ...prev]);
    void fetch('/api/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(annotation),
    }).catch(() => {});
  }, []);

  const deleteAnnotation = useCallback((id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    void fetch(`/api/annotations/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  }, []);

  const addBookmark = useCallback((bookmark: SlideBookmark) => {
    setBookmarks((prev) => [bookmark, ...prev]);
    void fetch('/api/bookmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bookmark),
    }).catch(() => {});
  }, []);

  const deleteBookmark = useCallback((id: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
    void fetch(`/api/bookmarks/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  }, []);

  const addExperiment = useCallback((experiment: Experiment) => {
    const cleanExp: Experiment = { ...experiment, isDemo: false, provenanceLabel: 'backend_measured' };
    setExperiments((prev) => [cleanExp, ...prev]);
    void fetch('/api/experiments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cleanExp),
    }).catch(() => {});
  }, []);

  const deleteCustomExperiment = useCallback((experimentId: string) => {
    setExperiments((prev) => prev.filter((e) => e.experimentId !== experimentId));
    void fetch(`/api/experiments/${encodeURIComponent(experimentId)}`, { method: 'DELETE' }).catch(() => {});
  }, []);

  const updateExperiment = useCallback((experimentId: string, patch: Partial<Experiment>) => {
    setExperiments((prev) =>
      prev.map((e) => (e.experimentId === experimentId ? { ...e, ...patch } : e))
    );
    void fetch(`/api/experiments/${encodeURIComponent(experimentId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }).catch(() => {});
  }, []);

  const addExportArtifact = useCallback((artifact: ExportArtifact) => {
    const clean: ExportArtifact = { ...artifact, isDemo: false };
    setExportsList((prev) => [clean, ...prev]);
    void fetch('/api/exports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(clean),
    }).catch(() => {});
  }, []);

  const addActivity = useCallback((entry: ActivityEntry) => {
    setActivities((prev) => [entry, ...prev].slice(0, 200));
  }, []);

  const trackJob = useCallback((job: SegmentationJob) => {
    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.jobId === job.jobId);
      if (idx === -1) return [job, ...prev].slice(0, 40);
      const next = [...prev];
      next[idx] = job;
      return next;
    });
    void fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(job),
    }).catch(() => {});
  }, []);

  const removeJob = useCallback((jobId: string) => {
    setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
    void fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' }).catch(() => {});
  }, []);

  const clearLocalWorkspace = useCallback(() => {
    setReconciliationParamsState(DEFAULT_RECON_PARAMS);
    try {
      localStorage.removeItem(STORAGE_KEY_RECON_PARAMS);
    } catch {
      // ignore
    }
  }, []);

  const activeArtifacts = useMemo(() => {
    if (!activeSlideId || !artifactsBySlide[activeSlideId]) {
      return {
        tiles: [],
        instances: [],
        candidates: [],
        reconciliation: null,
        boundaries: [],
        uncertainty: null,
      };
    }
    const art = artifactsBySlide[activeSlideId];
    return {
      tiles: art.tiles,
      instances: art.instances,
      candidates: art.candidates,
      reconciliation: art.reconciliation,
      boundaries: art.boundaries,
      uncertainty: art.uncertainty,
      engine: art.engine,
      analyzedAt: art.analyzedAt,
      durationMs: art.durationMs,
      localDetections: art.localDetections,
      skippedBackgroundTiles: art.skippedBackgroundTiles,
    };
  }, [activeSlideId, artifactsBySlide]);

  return (
    <ResearchContext.Provider
      value={{
        activeModule,
        setActiveModule,
        systemStatus,
        sseConnected,
        checkingConnection,
        refreshConnection,
        backendModalOpen,
        setBackendModalOpen,
        theme,
        toggleTheme,
        commandPaletteOpen,
        setCommandPaletteOpen,
        shortcutsOpen,
        setShortcutsOpen,
        jobsDrawerOpen,
        setJobsDrawerOpen,
        demoMode: false,
        setDemoMode: () => {},
        slides,
        datasets: STATIC_REFERENCE_DATASETS,
        activeSlideId,
        setActiveSlideId,
        activeSlide,
        artifactSummaries,
        addLocalSlide,
        addBackendSlide,
        uploadSlideFile,
        deleteSlide,
        tileSize,
        setTileSize,
        overlapPx,
        setOverlapPx,
        detectionThreshold,
        setDetectionThreshold,
        minNucleusAreaPx,
        setMinNucleusAreaPx,
        stainChannel,
        setStainChannel,
        stainBlend,
        setStainBlend,
        stainNormalization,
        setStainNormalization,
        reconciliationParams,
        setReconciliationParams,
        activeRoi,
        setActiveRoi,
        models,
        analyzingSlideId,
        analysisProgress,
        analysisError,
        runAnalysisForSlide,
        rerunReconciliation,
        activeArtifacts,
        selectedInstanceId,
        setSelectedInstanceId,
        editHistoryBySlide,
        updateSlideInstances,
        undoSlideEdit,
        redoSlideEdit,
        batchAnalyzing,
        batchProgress,
        runBatchAnalysis,
        sessionId,
        presence,
        toasts,
        pushToast,
        dismissToast,
        adjudications,
        saveAdjudication,
        clearAdjudication,
        annotations,
        addAnnotation,
        deleteAnnotation,
        bookmarks,
        addBookmark,
        deleteBookmark,
        jobs,
        trackJob,
        removeJob,
        experiments,
        addExperiment,
        deleteCustomExperiment,
        updateExperiment,
        exportsList,
        addExportArtifact,
        activities,
        addActivity,
        clearLocalWorkspace,
      }}
    >
      {children}
    </ResearchContext.Provider>
  );
}

export function useResearch(): ResearchContextValue {
  const ctx = useContext(ResearchContext);
  if (!ctx) throw new Error('useResearch must be used inside ResearchProvider');
  return ctx;
}
