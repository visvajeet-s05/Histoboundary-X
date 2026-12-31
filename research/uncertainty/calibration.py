"""Uncertainty calibration and selective prediction metrics (Contribution C)."""

from __future__ import annotations

from typing import Dict, List, Literal

Reliability = Literal["reliable", "uncertain", "rejected"]


def expected_calibration_error(
    confidences: List[float], accuracies: List[int], n_bins: int = 10
) -> float:
    if not confidences or len(confidences) != len(accuracies):
        raise ValueError("Confidences and accuracies must be non-empty and equal length.")
    n = len(confidences)
    ece = 0.0
    for b in range(n_bins):
        lo, hi = b / n_bins, (b + 1) / n_bins
        idxs = [
            i for i, c in enumerate(confidences)
            if (lo <= c < hi) or (b == n_bins - 1 and c == hi)
        ]
        if not idxs:
            continue
        avg_conf = sum(confidences[i] for i in idxs) / len(idxs)
        avg_acc = sum(accuracies[i] for i in idxs) / len(idxs)
        ece += (len(idxs) / n) * abs(avg_acc - avg_conf)
    return round(ece, 6)


def brier_score(probabilities: List[float], outcomes: List[int]) -> float:
    if not probabilities or len(probabilities) != len(outcomes):
        raise ValueError("Probabilities and outcomes must be non-empty and equal length.")
    return round(sum((p - y) ** 2 for p, y in zip(probabilities, outcomes)) / len(probabilities), 6)


def risk_coverage_curve(
    uncertainties: List[float], errors: List[int], steps: int = 10
) -> List[Dict[str, float]]:
    if not uncertainties or len(uncertainties) != len(errors):
        raise ValueError("Uncertainties and errors must be non-empty and equal length.")
    pairs = sorted(zip(uncertainties, errors), key=lambda x: x[0])
    n = len(pairs)
    curve: List[Dict[str, float]] = []
    for s in range(1, steps + 1):
        k = max(1, round((s / steps) * n))
        kept = pairs[:k]
        risk = sum(e for _, e in kept) / k
        curve.append({
            "coverage": round(k / n, 3),
            "risk": round(risk, 4),
            "abstentionThreshold": round(kept[-1][0], 4),
        })
    return curve


def classify_reliability(
    segmentation_uncertainty: float,
    association_uncertainty: float,
    boundary_uncertainty: float,
    accept_threshold: float = 0.25,
    reject_threshold: float = 0.50,
) -> Reliability:
    max_u = max(segmentation_uncertainty, association_uncertainty, boundary_uncertainty)
    if max_u >= reject_threshold:
        return "rejected"
    if max_u >= accept_threshold:
        return "uncertain"
    return "reliable"
