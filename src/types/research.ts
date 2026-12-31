export type ModuleId =
  | 'dashboard'
  | 'slides'
  | 'viewer'
  | 'segmentation'
  | 'reconciliation'
  | 'boundaries'
  | 'uncertainty'
  | 'experiments'
  | 'analytics'
  | 'exports';

export type JobState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export type ReliabilityState = 'reliable' | 'uncertain' | 'rejected';

export type AssociationDecision =
  | 'matched'
  | 'not_matched'
  | 'ambiguous'
  | 'rejected'
  | 'needs_review';

export type AssociationCategory =
  | 'duplicate_overlap'
  | 'boundary_fragment'
  | 'adjacent_distinct'
  | 'ambiguous';

export type BaselineMethodId = 'B1' | 'B2' | 'B3' | 'P1';
export type AblationId = 'A1' | 'A2' | 'A3' | 'A4' | 'A5';

export type DatasetSplit = 'train' | 'validation' | 'calibration' | 'test';

export type SupportedFormat = 'SVS' | 'TIFF' | 'BIGTIFF' | 'NDPI' | 'DICOM' | 'PNG' | 'JPEG';

export interface PyramidLevelInfo {
  level: number;
  widthPx: number;
  heightPx: number;
  downsample: number;
  tileWidthPx: number | null;
  tileHeightPx: number | null;
  mppX: number | null;
  mppY: number | null;
  compression: string | null;
  bitsPerSample: number | null;
  samplesPerPixel: number | null;
  role: 'base' | 'pyramid' | 'thumbnail' | 'label' | 'macro' | 'overview';
  description?: string | null;
}

export interface DicomWsiHeaderInfo {
  sopClassUid: string | null;
  transferSyntaxUid: string | null;
  transferSyntaxName: string | null;
  modality: string | null;
  imageType: string[];
  manufacturer: string | null;
  modelName: string | null;
  photometricInterpretation: string | null;
  samplesPerPixel: number | null;
  numberOfFrames: number | null;
  tileColumns: number | null;
  tileRows: number | null;
  totalPixelMatrixColumns: number | null;
  totalPixelMatrixRows: number | null;
  pixelSpacingMm: [number, number] | null;
  imagedVolumeWidthMm: number | null;
  imagedVolumeHeightMm: number | null;
  studyInstanceUid: string | null;
  seriesInstanceUid: string | null;
  isWholeSlideMicroscopy: boolean;
  tags: Record<string, string>;
}

export interface SvsHeaderInfo {
  tiffVariant: 'classic_le' | 'classic_be' | 'bigtiff_le' | 'bigtiff_be';
  ifdCount: number;
  appMag: number | null;
  mpp: number | null;
  stripeWidth: number | null;
  stripeHeight: number | null;
  filenameTag: string | null;
  scannerDate: string | null;
  scannerTime: string | null;
  aperioVersion: string | null;
  rawDescription: string | null;
}

export interface SystemServiceHealth {
  name: string;
  available: boolean;
  detail: string;
}

export interface SystemStatus {
  connected: boolean;
  baseUrl: string;
  apiVersion: string | null;
  lastCheckedAt: string;
  latencyMs: number | null;
  services: {
    api: SystemServiceHealth;
    database: SystemServiceHealth;
    worker: SystemServiceHealth;
    models: SystemServiceHealth;
    storage: SystemServiceHealth;
  };
  supportedFormats: SupportedFormat[];
  errorMessage: string | null;
}

export interface SlideMetadata {
  widthPx: number | null;
  heightPx: number | null;
  micronsPerPixelX: number | null;
  micronsPerPixelY: number | null;
  magnification: number | null;
  pyramidLevels: number | null;
  colorSpace: string | null;
  vendor: string | null;
  sha256: string | null;
  fileSizeBytes: number;
  tissueCoverageRatio: number | null;
  headerFormat?: 'SVS' | 'DICOM-PS3' | 'TIFF' | 'BIGTIFF' | 'PNG' | 'JPEG' | 'UNKNOWN';
  headerParsed?: boolean;
  pyramid?: PyramidLevelInfo[];
  svsHeader?: SvsHeaderInfo | null;
  dicomHeader?: DicomWsiHeaderInfo | null;
  warnings?: string[];
}

export interface Slide {
  id: string;
  filename: string;
  displayName: string;
  datasetId: string | null;
  format: SupportedFormat;
  organ: string | null;
  stain: string;
  registeredAt: string;
  status: 'uploaded' | 'indexed' | 'processing' | 'ready' | 'error';
  sourceType: 'backend' | 'local_upload' | 'demo_fixture';
  isDemo: boolean;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  metadata: SlideMetadata;
  duplicateOfSlideId: string | null;
  availableLayers: {
    original: boolean;
    tissueMask: boolean;
    tileGrid: boolean;
    rawPredictions: boolean;
    reconciledMasks: boolean;
    boundaryRefinement: boolean;
    uncertaintyMap: boolean;
  };
}

export interface Dataset {
  id: string;
  name: string;
  source: string;
  licenseStatus: 'verified' | 'requires_review' | 'not_installed';
  installed: boolean;
  imageCount: number | null;
  imageType: string;
  annotationAvailability: string;
  splits: DatasetSplit[];
  registeredAt: string | null;
  status: 'ready' | 'not_installed' | 'demo_fixture';
  isDemo: boolean;
  notes: string;
}

export interface Tile {
  tileId: string;
  slideId: string;
  row: number;
  col: number;
  /** Global slide coordinates in level-0 pixels */
  x: number;
  y: number;
  width: number;
  height: number;
  overlapPx: number;
  tissueRatio: number | null;
  rawInstanceCount: number | null;
  status: 'pending' | 'segmented' | 'reconciled' | 'skipped_background' | 'failed';
  processingMs: number | null;
}

export interface SegmentationModel {
  id: string;
  name: string;
  version: string;
  architecture: string;
  checkpointStatus: 'loaded' | 'available_on_disk' | 'not_configured';
  supportedInput: string;
  device: 'cuda' | 'cpu' | 'unavailable';
  available: boolean;
  license: string;
  notes: string;
}

export interface SegmentationConfig {
  slideId: string;
  modelId: string;
  tileSize: number;
  overlapPx: number;
  batchSize: number;
  device: 'auto' | 'cuda' | 'cpu';
  stainNormalization: 'none' | 'macenko' | 'reinhard';
  detectionThreshold: number;
  minNucleusAreaPx: number;
  preserveProbMaps: boolean;
}

export interface SegmentationJob {
  jobId: string;
  type: 'segmentation' | 'reconciliation' | 'experiment' | 'export';
  slideId: string | null;
  experimentId: string | null;
  status: JobState;
  stage: string;
  progressPct: number;
  completedUnits: number | null;
  totalUnits: number | null;
  startedAt: string;
  endedAt: string | null;
  errorMessage: string | null;
}

export interface Point2D {
  x: number;
  y: number;
}

export type NucleusCellClass =
  | 'unclassified'
  | 'tumor'
  | 'lymphocyte'
  | 'stromal'
  | 'macrophage'
  | 'necrotic';

export interface NucleusInstance {
  /** Global slide-level identity (null if raw tile-only or un-reconciled) */
  globalInstanceId: string | null;
  /** Local tile-scoped instance identifier */
  localInstanceId: string;
  originTileIds: string[];
  slideId: string;
  /** Centroid in global slide pixel coordinates */
  centroid: Point2D;
  /** Raw polygon contour in global slide pixel coordinates */
  rawContour: Point2D[];
  /** Boundary-refined polygon contour (null if refinement not run) */
  refinedContour: Point2D[] | null;
  areaPx: number;
  refinedAreaPx: number | null;
  perimeterPx: number | null;
  refinedPerimeterPx: number | null;
  circularity: number | null;
  crossesTileSeam: boolean;
  isDuplicateFragment: boolean;
  matchingStatus: AssociationDecision | 'singleton';
  reliabilityState: ReliabilityState;
  /** Uncertainty components (nullable; never collapse into one unexplained value) */
  segmentationUncertainty: number | null;
  instanceUncertainty: number | null;
  associationUncertainty: number | null;
  boundaryUncertainty: number | null;
  reconciliationHistory: string[];
  cellClass?: NucleusCellClass;
  isManualEdit?: boolean;
  isDemo: boolean;
}

export interface CandidateAssociation {
  candidateId: string;
  tileAId: string;
  tileBId: string;
  instanceAId: string;
  instanceBId: string;
  globalInstanceId: string | null;
  category: AssociationCategory;
  spatialOverlapIoU: number;
  centroidDistancePx: number;
  areaRatio: number;
  shapeSimilarity: number;
  boundaryCompatibility: number;
  appearanceSimilarity: number | null;
  matchingScore: number;
  scoreUncertainty: number | null;
  decision: AssociationDecision;
  decisionReason: string;
  isDemo: boolean;
}

export interface ReconciliationResult {
  reconciliationId: string;
  slideId: string;
  createdAt: string;
  strategy: 'constrained_bipartite' | 'graph_clustering' | 'iou_baseline';
  thresholds: {
    minScoreAccept: number;
    minScoreReview: number;
    maxCentroidDistPx: number;
    minBoundaryCompat: number;
    preventAdjacentMerge: boolean;
  };
  totalRawInstances: number;
  totalGlobalInstances: number;
  duplicatesRemoved: number;
  fragmentsReconciled: number;
  rejectedPairs: number;
  ambiguousPairs: number;
  reliableCount: number;
  uncertainCount: number;
  rejectedCount: number;
  isDemo: boolean;
}

export interface BoundaryRecord {
  instanceId: string;
  slideId: string;
  originTileIds: string[];
  rawAreaPx: number;
  refinedAreaPx: number;
  areaDeltaPct: number;
  rawPerimeterPx: number;
  refinedPerimeterPx: number;
  boundaryDisplacementPx: number;
  boundaryOverlapIoU: number;
  contourCompatibility: number;
  continuityScore: number;
  shapeDelta: number;
  conflictStatus: 'resolved' | 'seam_discontinuity' | 'adjacent_preserved' | 'abstained';
  isDemo: boolean;
}

export interface CalibrationBin {
  binCenter: number;
  predictedConfidence: number;
  observedAccuracy: number;
  sampleCount: number;
}

export interface RiskCoveragePoint {
  coverage: number;
  risk: number;
  abstentionThreshold: number;
}

export interface UncertaintySummary {
  slideId: string;
  calibrated: boolean;
  calibrationMethod: string | null;
  calibrationSplit: string | null;
  expectedCalibrationError: number | null;
  brierScore: number | null;
  reliableCount: number;
  uncertainCount: number;
  rejectedCount: number;
  meanSegUncertainty: number | null;
  meanAssocUncertainty: number | null;
  meanBoundaryUncertainty: number | null;
  calibrationBins: CalibrationBin[];
  riskCoverageCurve: RiskCoveragePoint[];
  isDemo: boolean;
}

export interface ExperimentConfiguration {
  methodId: BaselineMethodId;
  ablationId: AblationId | null;
  datasetId: string;
  split: DatasetSplit;
  modelId: string;
  modelVersion: string;
  tileSize: number;
  overlapPx: number;
  matchingStrategy: 'none' | 'iou_nms' | 'overlap_fusion' | 'constrained_bipartite' | 'graph_clustering';
  boundaryRefinement: boolean;
  uncertaintyScreening: boolean;
  calibrationEnabled: boolean;
  randomSeed: number;
  softwareVersion: string | null;
}

export interface ExperimentMetrics {
  dice: number | null;
  instanceF1: number | null;
  ajiPlus: number | null;
  panopticQuality: number | null;
  boundaryFScore: number | null;
  seamBoundaryFScore: number | null;
  duplicateInstanceRate: number | null;
  splitInstanceRate: number | null;
  mergeErrorRate: number | null;
  identityPrecision: number | null;
  identityRecall: number | null;
  identityF1: number | null;
  expectedCalibrationError: number | null;
  brierScore: number | null;
  runtimeSeconds: number | null;
  peakMemoryMb: number | null;
}

export interface Experiment {
  experimentId: string;
  name: string;
  description: string;
  status: JobState;
  jobId: string | null;
  stage: string;
  progressPct: number;
  startedAt: string | null;
  endedAt: string | null;
  failureReason: string | null;
  provenanceLabel: 'backend_measured' | 'demo_fixture';
  isDemo: boolean;
  config: ExperimentConfiguration;
  metrics: ExperimentMetrics | null;
}

export interface ExportArtifact {
  exportId: string;
  experimentId: string | null;
  slideId: string | null;
  artifactType:
    | 'reconciled_masks'
    | 'instance_csv'
    | 'geojson_polygons'
    | 'matching_records'
    | 'uncertainty_records'
    | 'experiment_metrics'
    | 'experiment_config'
    | 'research_report_json'
    | 'research_report_pdf';
  format: 'JSON' | 'CSV' | 'GeoJSON' | 'COCO' | 'GraphML' | 'PNG' | 'TIFF' | 'PDF';
  status: JobState;
  createdAt: string;
  fileSizeBytes: number | null;
  downloadUrl: string | null;
  isDemo: boolean;
}

export interface PipelineStageState {
  id: string;
  label: string;
  status: 'completed' | 'running' | 'pending' | 'failed' | 'unavailable';
  detail: string;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  category: 'slide' | 'segmentation' | 'reconciliation' | 'evaluation' | 'export';
  message: string;
  status: 'completed' | 'running' | 'failed' | 'info';
  isDemo: boolean;
}

export type AdjudicationDecision = 'accept_match' | 'keep_separate' | 'reject_artifact';

export interface AdjudicationRecord {
  instanceId: string;
  slideId: string;
  decision: AdjudicationDecision;
  note: string;
  reviewedAt: string;
  isDemo: boolean;
}

export interface RoiSelection {
  slideId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  createdAt: string;
}

export interface ManualAnnotation {
  id: string;
  slideId: string;
  label: string;
  points: Point2D[];
  createdAt: string;
}

export interface SlideBookmark {
  id: string;
  slideId: string;
  x: number;
  y: number;
  note: string;
  createdAt: string;
}

export interface ViewerViewport {
  zoom: number;
  panX: number;
  panY: number;
}

export interface ImageFilters {
  brightness: number;
  contrast: number;
  saturation: number;
}

export type StainChannel = 'he' | 'hematoxylin' | 'eosin';

export interface LocalDetectionInstance {
  local_instance_id: string;
  tile_id: string;
  tile_row: number;
  tile_col: number;
  centroid: [number, number];
  bbox: [number, number, number, number];
  area_px: number;
  perimeter_px: number;
  circularity: number;
  touches_tile_border: boolean;
  appearance_mean_rgb: [number, number, number];
}

export interface SlideAnalysisSummary {
  rawCount: number;
  globalCount: number;
  duplicatesRemoved: number;
  fragmentsReconciled: number;
  flaggedCount: number;
  tissueCoverageRatio: number | null;
  analyzedAt: string | null;
  durationMs: number | null;
  engine: string | null;
}

export interface SlideAnalysisArtifacts {
  slideId: string;
  tileSize: number;
  overlapPx: number;
  detectionThreshold: number;
  minNucleusAreaPx: number;
  stainNormalization: 'none' | 'macenko' | 'reinhard';
  engine: string;
  analyzedAt: string;
  durationMs: number;
  tissueCoverageRatio: number;
  tiles: Tile[];
  localDetections: LocalDetectionInstance[];
  instances: NucleusInstance[];
  candidates: CandidateAssociation[];
  reconciliation: ReconciliationResult | null;
  boundaries: BoundaryRecord[];
  uncertainty: UncertaintySummary | null;
  skippedBackgroundTiles?: number;
}

export interface PresencePeer {
  sessionId: string;
  label: string;
  activeModule: ModuleId | string;
  activeSlideId: string | null;
  lastSeen: string;
}

export interface SlideEditHistoryEntry {
  id: string;
  action: 'add' | 'delete' | 'split' | 'merge' | 'classify' | 'import_geojson' | 'undo' | 'redo';
  summary: string;
  timestamp: string;
  author: string;
}

export interface SlideEditHistoryMeta {
  undoDepth: number;
  redoDepth: number;
  recent: SlideEditHistoryEntry[];
}

export interface ThresholdSweepRow {
  threshold: number;
  label: string;
  rawCount: number;
  meanAreaPx: number;
  skippedTiles: number;
}

export interface ToastNotification {
  id: string;
  tone: 'teal' | 'info' | 'amber' | 'red';
  title: string;
  message?: string;
}
