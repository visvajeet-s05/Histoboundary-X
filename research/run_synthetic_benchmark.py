"""Standalone CLI to verify B2 (IoU NMS) vs P1 (Constrained Bipartite) on a deterministic synthetic fixture.

Run: python research/run_synthetic_benchmark.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from research.evaluation.metrics import identity_matching_prf
from research.tile_matching.reconciler import LocalInstance, ReconciliationConfig, reconcile_instances


def build_synthetic_cases() -> tuple[list[LocalInstance], set[tuple[str, str]]]:
    instances = [
        # 1. Overlap duplicate
        LocalInstance("T00#1", "T00", 0, 0, (254, 100), (236, 84, 272, 116), 900, 112, 0.88, False, (90, 45, 130)),
        LocalInstance("T01#1", "T01", 0, 1, (257, 101), (239, 85, 275, 117), 890, 111, 0.87, False, (92, 46, 128)),
        # 2. Boundary fragment across tile seam (low IoU, complementary border touches)
        LocalInstance("T00#2", "T00", 0, 0, (248, 220), (232, 204, 256, 236), 540, 88, 0.72, True, (85, 42, 122)),
        LocalInstance("T01#2", "T01", 0, 1, (262, 221), (253, 205, 278, 237), 560, 89, 0.74, True, (86, 44, 121)),
        # 3. Adjacent distinct nuclei near seam (must NOT merge)
        LocalInstance("T00#3", "T00", 0, 0, (238, 340), (222, 326, 254, 354), 710, 96, 0.89, False, (95, 50, 140)),
        LocalInstance("T01#3", "T01", 0, 1, (272, 340), (256, 326, 288, 354), 705, 95, 0.88, False, (94, 52, 138)),
    ]
    gt_pairs = {("T00#1", "T01#1"), ("T00#2", "T01#2")}
    return instances, gt_pairs


def main() -> None:
    instances, gt_pairs = build_synthetic_cases()
    results = {}
    for label, cfg in [
        ("B2_iou_baseline", ReconciliationConfig(strategy="iou_baseline")),
        ("P1_constrained_bipartite", ReconciliationConfig(strategy="constrained_bipartite")),
    ]:
        out = reconcile_instances(instances, cfg)
        pred_pairs = {
            (c.instance_a_id, c.instance_b_id)
            for c in out["candidates"]
            if c.decision == "matched"
        }
        prf = identity_matching_prf(pred_pairs, gt_pairs)
        results[label] = {
            "total_raw": out["total_raw_instances"],
            "total_global": out["total_global_instances"],
            "duplicates_removed": out["duplicates_removed"],
            "fragments_reconciled": out["fragments_reconciled"],
            "identity_matching": prf,
        }
    print(json.dumps({"note": "Synthetic unit benchmark only — not clinical/PanNuke evidence", "results": results}, indent=2))


if __name__ == "__main__":
    main()
