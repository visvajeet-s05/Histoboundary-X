# Research Workflow

1. **Slide Ingestion & Provenance:** Register WSI or patch files; preserve original filenames, SHA-256 digests, and dataset splits without mixing tiles from the same source slide across train/validation/test.
2. **Preprocessing & Overlapping Tiling:** Configure tile size (`256–512 px`), overlap (`0–128 px`), and optional stain normalization while tracking global level-0 origins `(x, y)`.
3. **Tile-Level Segmentation:** Run pretrained HoVer-Net or HoVer-NeXt baselines on the Python FastAPI backend to produce local instance masks and probability maps.
4. **Cross-Tile Instance Reconciliation:** Generate candidate pairs across neighboring tiles, compute normalized geometric/appearance features, apply constrained assignment with adjacent-nucleus protection, and assign global identities.
5. **Boundary-Consistent Reconstruction:** Fuse accepted matches into global coordinates while logging area/perimeter deltas and remaining seam discontinuities.
6. **Uncertainty & Reliability Screening:** Compute segmentation, instance, association, and boundary uncertainties; calibrate on a dedicated validation split; flag uncertain cases for manual review or reject incompatible associations.
7. **Benchmarking & Ablations:** Compare B1 (independent), B2 (IoU NMS), B3 (overlap fusion), and P1 (proposed) plus ablations A1–A5 under identical splits, checkpoints, and random seeds.
8. **Export & Reporting:** Export JSON configurations, CSV instance tables, GeoJSON polygons, mask pyramids, and reproducible evaluation reports.
