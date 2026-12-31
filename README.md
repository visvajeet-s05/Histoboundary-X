# HistoBoundary-X

**An Uncertainty-Aware Cross-Tile Instance Reconciliation Framework for Scalable Nuclei Segmentation in Whole-Slide Histopathology Images**

HistoBoundary-X is a computational pathology research workstation designed to inspect, configure, reconcile, and evaluate tile-based nuclei instance segmentation pipelines across whole-slide histopathology images (WSIs).

## Research Problem

Whole-slide images are too large to segment in a single forward pass, requiring overlapping tile extraction. Tile-based processing introduces:

- Nuclei split across neighboring tile boundaries.
- Duplicate detections in overlapping margins.
- Erroneous merges of adjacent distinct nuclei.
- Boundary discontinuities across seams.
- Unreliable reconstructions lacking uncertainty screening.

## Proposed Research Contributions (Pending Validation)

1. **Cross-Tile Instance Reconciliation:** Constrained bipartite/graph association separating duplicates, boundary fragments, and adjacent distinct nuclei using overlap, centroid distance, area ratio, shape similarity, boundary compatibility, and appearance similarity.
2. **Boundary-Consistent Reconstruction:** Global coordinate mapping and contour-consistent mask fusion preserving neighboring instance separation.
3. **Uncertainty-Aware Reliability Screening:** Separate segmentation, instance, association, and boundary uncertainty tracking with calibrated abstention (`reliable`, `uncertain`, `rejected`).

## Architecture

This repository contains the **React + TypeScript + Tailwind CSS** research workstation frontend. All scientific computation (OpenSlide pyramidal WSI I/O, PyTorch HoVer-Net/HoVer-NeXt inference, cross-tile reconciliation, calibration, and benchmark evaluation) is delegated to an external authoritative **Python FastAPI** backend configured via `VITE_API_BASE_URL`.

No generative AI API or browser-side JavaScript approximation is used to fabricate segmentation predictions or evaluation metrics.

## Getting Started

### Frontend Workstation (with built-in Express gateway)

```bash
npm install
npm run dev
```

### Authoritative Python FastAPI Backend (MySQL + OpenSlide + wsidicom + PyTorch)

```bash
pip install -r backend/requirements.txt
alembic upgrade head
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

Or run the full 5-service stack with Docker Compose (`mysql`, `fastapi-backend`, `worker`, `frontend`, `hbx_storage`):

```bash
docker compose up --build
```

Set `VITE_API_BASE_URL` in `.env` (for example `http://localhost:8000` or `/fastapi-proxy`) or configure it directly inside the application's **FastAPI Backend** connection modal. Set `HBX_DATABASE_URL` in `.env` for MySQL (falls back to SQLite automatically if unreachable).

## Verification Commands

```bash
npm run lint
npm run build
npx tsx src/tests/core.test.ts
npx tsx src/tests/features.test.ts
pytest tests/test_research.py -v
python research/run_synthetic_benchmark.py
```

## Ten Workstation Modules

1. **Research Dashboard** — Live health probes, KPI summary, pipeline stages, activity log.
2. **Slide Upload & Dataset Manager** — Drag-and-drop upload, validation, SHA-256 checksums, PanNuke/MoNuSeg/CoNSeP registry.
3. **Whole-Slide Viewer** — High-DPI pan/zoom canvas instrument, coordinate/scale bar readout, independent layer toggles, split raw-vs-reconciled view, clickable instance inspector.
4. **Nuclei Segmentation Studio** — Model registry (`GET /api/models`), tile/overlap/stain-normalization settings, async job submission & cancellation.
5. **Cross-Tile Reconciliation Studio** — Interactive bipartite matching graph, feature vector breakdown, decision reasoning, threshold controls.
6. **Boundary Analysis Studio** — Before/after contour comparison, area/perimeter delta, displacement, and conflict status.
7. **Uncertainty & Reliability Studio** — Spatial uncertainty heatmap, uncalibrated status warning, reliability diagrams, risk-coverage curve, manual-review queue.
8. **Experiment & Benchmark Center** — B1/B2/B3 vs P1 experiment configuration, A1–A5 ablation matrix, reproducible metrics table.
9. **Research Analytics** — Publication-oriented charts showing honest empty states until backend evaluations finish.
10. **Export & Documentation** — Real client-side JSON/CSV/GeoJSON exports flagged with provenance (`isDemo`), session history, and 15-section report structure.

## Scientific Transparency & Limitations

- Isolated `DEMO` fixtures exist solely for interface inspection prior to connecting the Python FastAPI backend and are visibly labeled across the UI and exports.
- Missing measurements and uncomputed metrics always render as `—` (never `0`).
- HistoBoundary-X is a research platform, not a clinical diagnostic system.

## Additional Documentation

- `docs/architecture.md`
- `docs/api-contract.md`
- `docs/research-workflow.md`
- `docs/ui-guide.md`
- `docs/antigravity-handover.md`
