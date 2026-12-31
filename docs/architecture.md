# HistoBoundary-X Architecture

## Frontend vs Authoritative Backend

| Responsibility | Layer |
| --- | --- |
| Navigation, forms, parameter validation, upload progress | React + TypeScript Frontend |
| Interactive WSI canvas rendering, overlays, split comparison | Frontend (`SlideCanvasViewer`) |
| Bipartite graph visualization & Recharts scientific plots | Frontend |
| OpenSlide pyramidal WSI reading & tissue detection | Python FastAPI Backend |
| PyTorch segmentation (`HoVer-Net` / `HoVer-NeXt`) | Python FastAPI Backend |
| Cross-tile reconciliation & boundary refinement | Python FastAPI Backend |
| Uncertainty calibration & selective prediction | Python FastAPI Backend |
| Benchmark evaluation (`Dice`, `AJI+`, `PQ`, `Seam F1`) | Python FastAPI Backend |

## Data Isolation

- `src/services/apiClient.ts` encapsulates the single REST contract to `VITE_API_BASE_URL`.
- `src/services/demoFixtures.ts` is strictly isolated and tags every record with `isDemo: true`.
- `src/context/ResearchContext.tsx` keeps live backend slides/experiments separate from local uploads and demo fixtures.

## Coordinate Convention

All global coordinates (`x`, `y`, `centroid`, `rawContour`, `refinedContour`, `Tile.x`, `Tile.y`) are expressed in **level-0 global slide pixels** with origin `(0, 0)` at top-left. When `micronsPerPixelX` / `micronsPerPixelY` are provided by slide metadata, micrometer readouts and dynamic scale bars are derived strictly from those values.
