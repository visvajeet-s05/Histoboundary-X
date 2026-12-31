"""Cross-tile nuclei instance reconciliation algorithm (Contribution A).

Handles overlap duplicates and tile-boundary fragments separately while enforcing
explicit constraints that prevent merging distinct adjacent nuclei.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Literal, Optional, Tuple

Decision = Literal["matched", "not_matched", "ambiguous", "rejected", "needs_review"]
Reliability = Literal["reliable", "uncertain", "rejected"]
Category = Literal["duplicate_overlap", "boundary_fragment", "adjacent_distinct", "ambiguous"]


@dataclass
class LocalInstance:
    local_instance_id: str
    tile_id: str
    tile_row: int
    tile_col: int
    centroid: Tuple[float, float]
    bbox: Tuple[float, float, float, float]  # (x_min, y_min, x_max, y_max) in level-0 px
    area_px: float
    perimeter_px: float
    circularity: float = 0.85
    touches_tile_border: bool = False
    appearance_mean_rgb: Optional[Tuple[float, float, float]] = None


@dataclass
class ReconciliationConfig:
    strategy: Literal["constrained_bipartite", "iou_baseline"] = "constrained_bipartite"
    min_score_accept: float = 0.68
    min_score_review: float = 0.40
    max_centroid_dist_px: float = 32.0
    min_boundary_compat: float = 0.45
    prevent_adjacent_merge: bool = True
    iou_baseline_threshold: float = 0.45
    weights: Dict[str, float] = field(
        default_factory=lambda: {
            "spatial_overlap": 0.30,
            "centroid_proximity": 0.22,
            "area_ratio": 0.14,
            "shape_similarity": 0.12,
            "boundary_compatibility": 0.14,
            "appearance_similarity": 0.08,
        }
    )


@dataclass
class CandidateAssociation:
    candidate_id: str
    tile_a_id: str
    tile_b_id: str
    instance_a_id: str
    instance_b_id: str
    category: Category
    spatial_overlap_iou: float
    centroid_distance_px: float
    area_ratio: float
    shape_similarity: float
    boundary_compatibility: float
    appearance_similarity: Optional[float]
    matching_score: float
    score_uncertainty: float
    decision: Decision
    decision_reason: str
    global_instance_id: Optional[str] = None


def bbox_iou(a: Tuple[float, float, float, float], b: Tuple[float, float, float, float]) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    area_b = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
    union = area_a + area_b - inter
    return inter / union if union > 0.0 else 0.0


def _appearance_similarity(
    a: Optional[Tuple[float, float, float]], b: Optional[Tuple[float, float, float]]
) -> Optional[float]:
    if a is None or b is None:
        return None
    dist = math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))
    max_dist = math.sqrt(3.0 * (255.0 ** 2))
    return max(0.0, 1.0 - dist / max_dist)


def _tiles_adjacent(a: LocalInstance, b: LocalInstance) -> bool:
    if a.tile_id == b.tile_id:
        return False
    return abs(a.tile_row - b.tile_row) <= 1 and abs(a.tile_col - b.tile_col) <= 1


def score_candidate_pair(
    a: LocalInstance, b: LocalInstance, config: ReconciliationConfig
) -> CandidateAssociation:
    iou = bbox_iou(a.bbox, b.bbox)
    dist = math.hypot(a.centroid[0] - b.centroid[0], a.centroid[1] - b.centroid[1])
    prox = max(0.0, 1.0 - dist / max(1e-6, config.max_centroid_dist_px))
    area_ratio = min(a.area_px, b.area_px) / max(1e-6, max(a.area_px, b.area_px))
    shape_sim = max(0.0, 1.0 - abs(a.circularity - b.circularity))

    # Boundary compatibility favors overlapping duplicates or border-touching fragments
    if iou >= 0.55:
        bnd_compat = min(1.0, 0.70 + 0.30 * shape_sim)
        category: Category = "duplicate_overlap"
    elif a.touches_tile_border and b.touches_tile_border and dist <= config.max_centroid_dist_px * 0.9:
        bnd_compat = min(1.0, 0.55 + 0.35 * prox)
        category = "boundary_fragment"
    elif iou < 0.12 and not (a.touches_tile_border and b.touches_tile_border):
        bnd_compat = max(0.0, 0.35 * prox)
        category = "adjacent_distinct"
    else:
        bnd_compat = 0.45 * prox + 0.35 * shape_sim
        category = "ambiguous"

    app_sim = _appearance_similarity(a.appearance_mean_rgb, b.appearance_mean_rgb)

    if category == "boundary_fragment":
        # Seam-cut fragments naturally have low IoU; rely on boundary, proximity, shape & appearance
        w = {
            "spatial_overlap": 0.04,
            "centroid_proximity": 0.24,
            "area_ratio": 0.16,
            "shape_similarity": 0.14,
            "boundary_compatibility": 0.26,
            "appearance_similarity": 0.16,
        }
    else:
        w = dict(config.weights)
    if app_sim is None:
        w.pop("appearance_similarity", None)
    w_sum = sum(w.values()) or 1.0

    score = (
        w["spatial_overlap"] * iou
        + w["centroid_proximity"] * prox
        + w["area_ratio"] * area_ratio
        + w["shape_similarity"] * shape_sim
        + w["boundary_compatibility"] * bnd_compat
        + (w.get("appearance_similarity", 0.0) * (app_sim or 0.0))
    ) / w_sum

    # Simple dispersion-based association uncertainty across core features
    feature_vals = [iou, prox, area_ratio, shape_sim, bnd_compat]
    mean_f = sum(feature_vals) / len(feature_vals)
    std_f = math.sqrt(sum((v - mean_f) ** 2 for v in feature_vals) / len(feature_vals))
    score_unc = round(min(1.0, std_f * 1.15), 4)

    if config.strategy == "iou_baseline":
        if iou >= config.iou_baseline_threshold:
            decision: Decision = "matched"
            reason = f"IoU baseline match (IoU={iou:.2f} >= {config.iou_baseline_threshold:.2f})."
        else:
            decision = "rejected"
            reason = f"IoU baseline reject (IoU={iou:.2f} < {config.iou_baseline_threshold:.2f})."
    else:
        if config.prevent_adjacent_merge and category == "adjacent_distinct":
            decision = "rejected"
            reason = "Adjacent-nucleus merge protection preserved separate instances."
        elif (
            score >= config.min_score_accept
            and dist <= config.max_centroid_dist_px
            and bnd_compat >= config.min_boundary_compat
        ):
            decision = "matched"
            reason = f"Accepted {category.replace('_', ' ')} (S={score:.2f}, compat={bnd_compat:.2f})."
        elif score >= config.min_score_review:
            decision = "ambiguous" if score_unc >= 0.25 else "needs_review"
            reason = f"Score inside abstention band [{config.min_score_review:.2f}, {config.min_score_accept:.2f}); routed for review."
        else:
            decision = "rejected"
            reason = f"Evidence insufficient for identity merge (S={score:.2f})."

    return CandidateAssociation(
        candidate_id=f"CAND-{a.local_instance_id}-{b.local_instance_id}",
        tile_a_id=a.tile_id,
        tile_b_id=b.tile_id,
        instance_a_id=a.local_instance_id,
        instance_b_id=b.local_instance_id,
        category=category,
        spatial_overlap_iou=round(iou, 4),
        centroid_distance_px=round(dist, 2),
        area_ratio=round(area_ratio, 4),
        shape_similarity=round(shape_sim, 4),
        boundary_compatibility=round(bnd_compat, 4),
        appearance_similarity=round(app_sim, 4) if app_sim is not None else None,
        matching_score=round(score, 4),
        score_uncertainty=score_unc,
        decision=decision,
        decision_reason=reason,
    )


def reconcile_instances(
    instances: List[LocalInstance], config: Optional[ReconciliationConfig] = None
) -> Dict[str, object]:
    """Run constrained cross-tile reconciliation and assign global nucleus IDs."""
    cfg = config or ReconciliationConfig()
    candidates: List[CandidateAssociation] = []

    for i in range(len(instances)):
        for j in range(i + 1, len(instances)):
            a, b = instances[i], instances[j]
            if not _tiles_adjacent(a, b):
                continue
            dist = math.hypot(a.centroid[0] - b.centroid[0], a.centroid[1] - b.centroid[1])
            if dist > cfg.max_centroid_dist_px * 1.5 and bbox_iou(a.bbox, b.bbox) == 0.0:
                continue
            candidates.append(score_candidate_pair(a, b, cfg))

    # Enforce 1-to-1 constrained greedy assignment on matched pairs ordered by descending score
    matched_sorted = sorted(
        [c for c in candidates if c.decision == "matched"],
        key=lambda c: c.matching_score,
        reverse=True,
    )
    assigned_local: Dict[str, str] = {}
    used_nodes = set()
    next_gid = 1

    for c in matched_sorted:
        if c.instance_a_id in used_nodes or c.instance_b_id in used_nodes:
            c.decision = "ambiguous"
            c.decision_reason = "Conflict with higher-scoring assignment; flagged for manual review."
            continue
        gid = f"G-{next_gid:05d}"
        next_gid += 1
        assigned_local[c.instance_a_id] = gid
        assigned_local[c.instance_b_id] = gid
        c.global_instance_id = gid
        used_nodes.add(c.instance_a_id)
        used_nodes.add(c.instance_b_id)

    for inst in instances:
        if inst.local_instance_id not in assigned_local:
            assigned_local[inst.local_instance_id] = f"G-{next_gid:05d}"
            next_gid += 1

    unique_globals = set(assigned_local.values())
    duplicates_removed = sum(1 for c in candidates if c.decision == "matched" and c.category == "duplicate_overlap")
    fragments_reconciled = sum(1 for c in candidates if c.decision == "matched" and c.category == "boundary_fragment")

    return {
        "strategy": cfg.strategy,
        "total_raw_instances": len(instances),
        "total_global_instances": len(unique_globals),
        "duplicates_removed": duplicates_removed,
        "fragments_reconciled": fragments_reconciled,
        "rejected_pairs": sum(1 for c in candidates if c.decision == "rejected"),
        "ambiguous_pairs": sum(1 for c in candidates if c.decision in {"ambiguous", "needs_review"}),
        "local_to_global": assigned_local,
        "candidates": candidates,
    }
