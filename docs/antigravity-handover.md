# HistoBoundary-X — Antigravity Engineering Handover

> **Continuation Directive:**
> Inspect this repository before changing anything. Preserve the existing frontend, design system, routes, API contract and useful implementation. Implement the Python research backend and actual algorithms in the existing project structure. Do not build a competing application.

## 1. Repository Structure

- `src/` — React 19 + TypeScript + Tailwind CSS v4 frontend workstation (10 unified modules).
  - `src/context/ResearchContext.tsx` — Centralized workspace state, SSE listener, persistence, and Python engine dispatch.
  - `src/services/apiClient.ts` — Centralized typed HTTP client configured via `VITE_API_BASE_URL`.
  - `src/services/tileStreamClient.ts` & `src/hooks/useTileStream.ts` — Real-time WebSocket chunked tile telemetry client.
  - `src/services/wsiHeaderParser.ts` — Pure TypeScript binary header parser for Aperio SVS / TIFF / BigTIFF & DICOM-PS3.
  - `src/components/reconciliation/BoundaryStitchingTuner.tsx` — Interactive cross-tile overlap blending & watershed merging parameter tuner.
  - `src/components/viewers/LiveTileStreamPanel.tsx` — Live WebSocket progress bar, throughput, latency sparkline, and ETA monitor.
  - `src/components/modals/WsiHeaderInspector.tsx` — Modal displaying extracted pyramid levels, MPP, AppMag, and DICOM/SVS tags.
- `server.ts` — Express + Vite dev/prod hosting gateway with SSE `/api/events`, native RFC 6455 WebSocket `/ws/tiles/:jobId`, header inspection `/api/slides/inspect-header`, workspace JSON persistence, and `python3` bridge to `research.*`.
- `backend/main.py` — Authoritative Python FastAPI starter backend with `/api/health`, `/api/system/status`, `/api/slides/upload`, `/api/slides/inspect-header`, `/api/reconciliation/run-sync`, `/api/segmentation/stream-jobs`, and `WS /ws/tiles/{job_id}`.
- `research/` — Pure Python scientific algorithms:
  - `research/tile_matching/reconciler.py` — Constrained bipartite cross-tile reconciliation.
  - `research/boundary_refinement/refiner.py` — Boundary continuity metrics.
  - `research/uncertainty/calibration.py` — ECE, Brier score, risk-coverage curve, reliability states.
  - `research/evaluation/metrics.py` — Dice, identity PRF, duplicate/split/merge error rates.
  - `research/wsi_headers.py` — Pure stdlib Python Aperio SVS/TIFF/BigTIFF & DICOM-PS3 binary header parser.
- `tests/test_research.py` — Python unit tests (`pytest`).
- `src/tests/` — TypeScript unit tests (`npx tsx`).

## 2. Frontend Technology Versions

- React `19.0.1`, React DOM `19.0.1`
- TypeScript `7.0.2`
- Vite `8.3.0` (`@tailwindcss/vite` `4.3.3`)
- Recharts `3.11.3`, Lucide React `0.546.0`
- Express `4.21.2` (host gateway only)

## 3. Build & Run Commands

```bash
npm install                      # clean install (esbuild aligned with vite@8)
npm run lint                     # tsc --noEmit
npm run build                    # vite build -> dist/
npm run dev                      # tsx server.ts (http://localhost:3000)
npx tsx src/tests/core.test.ts
npx tsx src/tests/features.test.ts
```

Optional Python FastAPI server (requires Python 3.10+):
```bash
pip install -r backend/requirements.txt
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
pytest tests/test_research.py -v
```

## 4. Environment Variables

- `VITE_API_BASE_URL` — Authoritative Python FastAPI URL (blank uses built-in `/api/*` Express gateway; set `http://localhost:8000` or `/fastapi-proxy` for FastAPI).
- `FASTAPI_PROXY_TARGET` — Dev-proxy target (`http://localhost:8000`, WebSocket-enabled `ws: true`).
- `HBX_STORAGE_DIR` — FastAPI slide storage directory.
- `HBX_CORS_ORIGINS` — Allowed CORS origins for FastAPI.

## 5. Coordinate & ID Conventions

- Global level-0 pixel origin `(0, 0)` at top-left; `+X` right, `+Y` bottom.
- Local tile instance IDs (`localInstanceId`, e.g., `T00_01#3`) are strictly distinct from global nucleus IDs (`globalInstanceId`, e.g., `G-00012`).
- Missing measurements remain `null` (rendered as `—`), never `0`.
- Demo fixtures are isolated in `src/services/demoFixtures.ts` and tagged `isDemo: true`.

## 6. Key Implemented Upgrades

1. **Cross-Tile Boundary Stitching Parameter Tuner** (`BoundaryStitchingTuner.tsx`) — Live overlap blending preview (`cosine_hann`, `linear_feather`, `alpha_split`, `hard_cut`, `seam_residual`) with interactive watershed marker/saddle thresholds, seam gap bridge control, adjacent convexity guard, and direct apply to Python reconciler.
2. **Real-Time WebSocket Tile Stream** (`WS /ws/tiles/{job_id}`) — Implemented in both `backend/main.py` and `server.ts` + typed frontend client (`tileStreamClient.ts`, `useTileStream.ts`, `LiveTileStreamPanel.tsx`).
3. **Native DICOM-PS3 & Aperio SVS Header Parsing** (`research/wsi_headers.py`, `src/services/wsiHeaderParser.ts`, `WsiHeaderInspector.tsx`) — Automatic IFD/BigTIFF/DICOM Part-10 binary parsing with pyramid level extraction, MPP, AppMag, tile dimensions, compression, and PHI-redacted DICOM tags.

## 7. Remaining Backend Implementation Work

1. Supply verified, licensed pretrained PyTorch weights for HoVer-Net / HoVer-NeXt via `HBX_HOVERNET_WEIGHTS` / `HBX_HOVERNEXT_WEIGHTS` (no weights are bundled or fabricated).
2. Add ground-truth dataset split & annotation validation adapters (PanNuke, MoNuSeg, CoNSeP, COCO/GeoJSON) and benchmark evaluator jobs.
3. Optional: add Celery/Redis if migrating beyond the included database-polling `backend/workers/cli_worker.py`.
4. Optional: install Docker Desktop on this host to run the full 5-service `docker-compose.yml` (`mysql`, `fastapi-backend`, `worker`, `frontend`, `hbx_storage`).

## 8. Verified Local Runtime State & Known Limitations

- **Python 3.12.10** installed with `fastapi`, `sqlalchemy`, `alembic`, `pymysql`, `openslide-python` + `openslide-bin`, `wsidicom`, `pydicom`, `torch 2.16.0+cpu`, and `torchvision`.
- **Database:** Connected live to XAMPP MariaDB `10.4.32-MariaDB` (`histoboundary_x`, Alembic revision `0001_initial_schema`, 6 tables verified). Note: XAMPP accepted an empty `root` password on localhost (`root:@127.0.0.1:3306`); update `.env` if you set a password.
- **DZI Pyramid & Viewer:** FastAPI serves real DZI pyramids via `openslide`/`wsidicom`/`pillow` and `OpenSeadragonViewer.tsx` is wired into the **Pyramid (OSD)** view in `ViewerPage.tsx`.
- **No NVIDIA GPU detected** on this Windows host (`CUDA: False`); PyTorch runs on CPU.
- **Plain `npm install` succeeds** without `--legacy-peer-deps` (`esbuild@^0.28.0`).
- **Clinical/benchmark metrics** remain `null` until real labeled evaluations are executed.
