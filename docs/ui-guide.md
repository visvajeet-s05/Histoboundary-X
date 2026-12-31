# Workstation UI Guide

- **01. Research Dashboard:** Inspect live FastAPI connection health, pipeline readiness, and recent workstation activity.
- **02. Slide Upload & Dataset Manager:** Drag and drop PNG, JPEG, TIFF, BigTIFF, SVS, or NDPI files; review PanNuke, MoNuSeg, and CoNSeP dataset readiness.
- **03. Whole-Slide Viewer:** Scroll to zoom, drag to pan, toggle independent overlay layers, drag the Raw vs Reconciled split slider, or click any nucleus contour to open the Instance Inspector.
- **04. Segmentation Studio:** Select a backend model checkpoint, configure tile size/overlap/stain normalization, and track asynchronous segmentation jobs.
- **05. Reconciliation Studio:** Click edges in the Tile-Boundary Matching Graph or rows in the Candidate Table to inspect IoU, centroid distance, area ratio, boundary compatibility, and decision reasoning.
- **06. Boundary Analysis Studio:** Inspect before/after contour reconstruction and seam-region displacement metrics.
- **07. Uncertainty Studio:** Review the spatial uncertainty heatmap, calibration diagrams, and ranked manual-review queue.
- **08. Experiment Center:** Save B1/B2/B3/P1 benchmark configurations and inspect the A1–A5 ablation matrix.
- **09. Research Analytics:** Examine comparative plots once completed FastAPI benchmark evaluations are available.
- **10. Export & Docs:** Download JSON configs, CSV instance tables, and GeoJSON polygons flagged with provenance metadata.
