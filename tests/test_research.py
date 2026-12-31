"""Unit tests for HistoBoundary-X research engine."""

from __future__ import annotations

import pytest

from research.boundary_refinement.refiner import compute_boundary_metrics
from research.evaluation.metrics import duplicate_split_merge_rates, identity_matching_prf
from research.tile_matching.reconciler import (
    LocalInstance,
    ReconciliationConfig,
    reconcile_instances,
)
from research.uncertainty.calibration import (
    brier_score,
    classify_reliability,
    expected_calibration_error,
    risk_coverage_curve,
)


def test_reconciler_separates_duplicate_fragment_and_adjacent() -> None:
    instances = [
        LocalInstance("T00#1", "T00", 0, 0, (254, 100), (236, 84, 272, 116), 900, 112, 0.88, False, (90, 45, 130)),
        LocalInstance("T01#1", "T01", 0, 1, (257, 101), (239, 85, 275, 117), 890, 111, 0.87, False, (92, 46, 128)),
        LocalInstance("T00#2", "T00", 0, 0, (248, 220), (232, 204, 256, 236), 540, 88, 0.72, True, (85, 42, 122)),
        LocalInstance("T01#2", "T01", 0, 1, (262, 221), (253, 205, 278, 237), 560, 89, 0.74, True, (86, 44, 121)),
        LocalInstance("T00#3", "T00", 0, 0, (238, 340), (222, 326, 254, 354), 710, 96, 0.89, False, (95, 50, 140)),
        LocalInstance("T01#3", "T01", 0, 1, (272, 340), (256, 326, 288, 354), 705, 95, 0.88, False, (94, 52, 138)),
    ]
    out = reconcile_instances(instances, ReconciliationConfig(strategy="constrained_bipartite"))
    assert out["duplicates_removed"] == 1
    assert out["fragments_reconciled"] == 1
    assert out["total_global_instances"] == 4
    # Adjacent distinct pair must never be merged
    assert out["local_to_global"]["T00#3"] != out["local_to_global"]["T01#3"]


def test_boundary_metrics_detects_discontinuity() -> None:
    res = compute_boundary_metrics(800, 850, 102, 104, 4.2, 0.45)
    assert res["conflict_status"] == "seam_discontinuity"


def test_uncertainty_ece_brier_and_reliability() -> None:
    ece = expected_calibration_error([0.9, 0.9, 0.1, 0.1], [1, 1, 0, 0], n_bins=5)
    assert ece == pytest.approx(0.1, abs=1e-4)
    bs = brier_score([0.9, 0.1], [1, 0])
    assert bs == pytest.approx(0.01, abs=1e-4)
    rc = risk_coverage_curve([0.05, 0.15, 0.4, 0.8], [0, 0, 1, 1], steps=2)
    assert len(rc) == 2
    assert rc[0]["risk"] <= rc[1]["risk"]
    assert classify_reliability(0.1, 0.1, 0.1) == "reliable"
    assert classify_reliability(0.3, 0.1, 0.1) == "uncertain"
    assert classify_reliability(0.55, 0.1, 0.1) == "rejected"


def test_evaluation_metrics() -> None:
    prf = identity_matching_prf({("a", "b"), ("c", "d")}, {("a", "b"), ("e", "f")})
    assert prf["f1"] == pytest.approx(0.5, abs=1e-3)
    rates = duplicate_split_merge_rates(
        gt_to_pred_global_ids={"gt1": ["p1", "p2"], "gt2": ["p3"]},
        pred_to_gt_ids={"p1": ["gt1"], "p2": ["gt1"], "p3": ["gt2", "gt3"]},
    )
    assert rates["split_instance_rate"] == 0.5
    assert rates["merge_error_rate"] == pytest.approx(1 / 3, abs=1e-3)


def test_wsi_header_parser_svs_and_dicom(tmp_path) -> None:
    import struct
    from research.wsi_headers import inspect_wsi_header

    # Minimal DICOM-PS3 Part 10 VL-WSI header
    buf = bytearray(128) + b"DICM"

    def add_str(g: int, e: int, vr: bytes, val: bytes) -> None:
        if len(val) % 2 == 1:
            val += b" "
        buf.extend(struct.pack("<HH2sH", g, e, vr, len(val)))
        buf.extend(val)

    def add_ul(g: int, e: int, val: int) -> None:
        buf.extend(struct.pack("<HH2sHI", g, e, b"UL", 4, val))

    add_str(0x0002, 0x0010, b"UI", b"1.2.840.10008.1.2.1")
    add_str(0x0008, 0x0016, b"UI", b"1.2.840.10008.5.1.4.1.1.77.1.6")
    add_str(0x0010, 0x0010, b"PN", b"TEST^PATIENT")
    add_str(0x0028, 0x0030, b"DS", b"0.00025\\0.00025")
    add_ul(0x0048, 0x0006, 20480)
    add_ul(0x0048, 0x0007, 16384)

    dcm_path = tmp_path / "sample.dcm"
    dcm_path.write_bytes(bytes(buf))
    parsed = inspect_wsi_header(dcm_path)
    assert parsed["headerFormat"] == "DICOM-PS3"
    assert parsed["widthPx"] == 20480
    assert parsed["heightPx"] == 16384
    assert parsed["micronsPerPixelX"] == 0.25
    assert parsed["dicomHeader"]["isWholeSlideMicroscopy"] is True
    assert parsed["dicomHeader"]["tags"]["(0010,0010)"] == "[REDACTED]"


def test_he_deconv_detects_hematoxylin_nuclei() -> None:
    import numpy as np
    from backend.workers.inference_worker import segment_tile_he_deconv

    # Eosin-stained stroma backdrop with two distinct purple Hematoxylin nuclei
    tile = np.full((128, 128, 3), [230, 180, 205], dtype=np.uint8)
    yy, xx = np.ogrid[:128, :128]
    for cy, cx in [(40, 40), (88, 86)]:
        mask = (yy - cy) ** 2 + (xx - cx) ** 2 <= 10 ** 2
        tile[mask] = [85, 32, 110]

    res = segment_tile_he_deconv(tile, "T00_00", 0, 0, detection_threshold=0.45, min_area_px=30)
    assert res["status"] == "segmented"
    assert res["nucleiCount"] == 2
    assert res["tissueRatio"] > 0.5
    assert all(inst["area_px"] > 100 for inst in res["instances"])
