# HistoBoundary-X API Contract (Python FastAPI)

Base URL: configurable via `VITE_API_BASE_URL` or the workstation's **FastAPI Backend** connection dialog.

## Endpoints

### Health
- `GET /api/health` → `{ "status": "ok", "version": "..." }`
- `GET /api/system/status` → `SystemStatus`

### Slides
- `POST /api/slides/upload` (multipart/form-data `file` on FastAPI; base64 JSON on Express gateway) → `Slide` (auto-extracts Aperio SVS/TIFF/BigTIFF & DICOM-PS3 headers + pyramid levels)
- `POST /api/slides/inspect-header` (file prefix on FastAPI / base64 JSON on Express) → `ParsedWsiHeader` (`headerFormat`, `pyramid[]`, `svsHeader`, `dicomHeader`, `warnings[]`)
- `GET /api/slides` → `Slide[]`
- `GET /api/slides/{slide_id}` → `Slide`
- `GET /api/slides/{slide_id}/metadata` → `SlideMetadata`
- `GET /api/slides/{slide_id}/tiles` → `Tile[]` (persisted `tile_results` rows in MySQL/SQLite)
- `GET /api/slides/{slide_id}/tile-source` → DeepZoom (DZI) descriptor (`openslide` / `wsidicom` / `pillow`)
- `GET /api/slides/{slide_id}/dzi_files/{level}/{col}_{row}.{fmt}` → pyramidal tile image stream
- `DELETE /api/slides/{slide_id}` → delete slide record and stored file

### Real-Time WebSocket Tile Stream
- `POST /api/segmentation/stream-jobs` (`{ slideId, modelId, tileSize, overlapPx, widthPx, heightPx, detectionThreshold, minNucleusAreaPx }`) → `SegmentationJob`
- `WS /ws/tiles/{job_id}` (and wildcard `WS /ws/tiles/live`) → streams JSON events: `connected`, `job_started`, `tile_chunk`, `job_completed`, `job_failed`, `job_cancelled`, `heartbeat`
  - Each `tile_chunk` event carries `chunkIndex`, `totalChunks`, `tileId`, `(x, y, width, height)`, `latencyMs`, `throughputTilesPerSec`, `memoryMb`, `etaSeconds`, `progressPct`, and `nucleiDetected` (`int` for `he-deconv-otsu` or `null` when PyTorch weights are not mounted).

### Segmentation
- `GET /api/models` → `SegmentationModel[]`
- `GET /api/models/{model_id}` → `SegmentationModel`
- `POST /api/segmentation/jobs` (`SegmentationConfig`) → `SegmentationJob`
- `GET /api/jobs` → `SegmentationJob[]`
- `GET /api/jobs/{job_id}` → `SegmentationJob`
- `GET /api/jobs/{job_id}/tiles` → persisted per-tile results and local detections
- `POST /api/jobs/{job_id}/cancel` → `SegmentationJob`
- `GET /api/slides/{slide_id}/segmentation` → `NucleusInstance[]`

### Reconciliation
- `POST /api/reconciliation/jobs` → `SegmentationJob`
- `POST /api/reconciliation/run-sync` → synchronous Python reconciler (persists to `reconciliation_artifacts` when `slideId` is provided)
- `GET /api/reconciliation/slides/{slide_id}` → persisted reconciliation runs for a slide
- `GET /api/reconciliation/{reconciliation_id}` → `ReconciliationResult`
- `GET /api/reconciliation/{reconciliation_id}/candidates` → `CandidateAssociation[]`
- `GET /api/reconciliation/{reconciliation_id}/instances` → `NucleusInstance[]`

### Boundary Analysis
- `GET /api/boundaries/{slide_id}` → `BoundaryRecord[]`
- `GET /api/boundaries/instances/{instance_id}` → `BoundaryRecord`

### Uncertainty
- `GET /api/uncertainty/{slide_id}` → `UncertaintySummary`
- `GET /api/uncertainty/instances/{instance_id}` → `NucleusInstance`
- `GET /api/uncertainty/calibration/{experiment_id}` → `UncertaintySummary`

### Experiments
- `POST /api/experiments` → `Experiment`
- `GET /api/experiments` → `Experiment[]`
- `GET /api/experiments/{experiment_id}` → `Experiment`
- `POST /api/experiments/{experiment_id}/run` → `SegmentationJob`
- `GET /api/experiments/{experiment_id}/metrics` → `ExperimentMetrics`
- `GET /api/experiments/{experiment_id}/results` → `Experiment`

### Exports
- `POST /api/exports` → `ExportArtifact`
- `GET /api/exports/{export_id}` → `ExportArtifact`
- `GET /api/exports/{export_id}/download` → binary stream

## Job States

`queued` | `running` | `completed` | `failed` | `cancelled`

## Error Handling

The frontend handles `404` (Not Found), `422` (Validation Error), `5xx` (Server Error), request timeouts, and network failures via `ApiError` in `src/services/apiClient.ts`.
