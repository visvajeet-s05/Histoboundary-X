"""Boundary consistency diagnostics (Contribution B)."""

from __future__ import annotations

import math
from typing import Dict


def compute_boundary_metrics(
    raw_area_px: float,
    refined_area_px: float,
    raw_perimeter_px: float,
    refined_perimeter_px: float,
    boundary_displacement_px: float,
    boundary_overlap_iou: float,
    is_adjacent_preserved: bool = False,
) -> Dict[str, object]:
    area_delta_pct = (
        ((refined_area_px - raw_area_px) / raw_area_px) * 100.0 if raw_area_px > 0 else 0.0
    )
    raw_circ = (4.0 * math.pi * raw_area_px) / max(1e-6, raw_perimeter_px ** 2)
    ref_circ = (4.0 * math.pi * refined_area_px) / max(1e-6, refined_perimeter_px ** 2)
    shape_delta = abs(ref_circ - raw_circ)
    continuity_score = max(0.0, min(1.0, 0.65 * boundary_overlap_iou + 0.35 * max(0.0, 1.0 - boundary_displacement_px / 8.0)))

    if is_adjacent_preserved:
        status = "adjacent_preserved"
    elif boundary_overlap_iou < 0.60 or boundary_displacement_px > 3.5:
        status = "seam_discontinuity"
    else:
        status = "resolved"

    return {
        "area_delta_pct": round(area_delta_pct, 2),
        "shape_delta": round(shape_delta, 4),
        "continuity_score": round(continuity_score, 4),
        "conflict_status": status,
    }
