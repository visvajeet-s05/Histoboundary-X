"""Scientific evaluation metrics for nuclei instance reconciliation."""

from __future__ import annotations

from typing import Dict, List, Set


def dice_coefficient(pred_pixels: Set[int], gt_pixels: Set[int]) -> float:
    if not pred_pixels and not gt_pixels:
        return 1.0
    if not pred_pixels or not gt_pixels:
        return 0.0
    inter = len(pred_pixels & gt_pixels)
    return round((2.0 * inter) / (len(pred_pixels) + len(gt_pixels)), 6)


def identity_matching_prf(
    predicted_pairs: Set[tuple], ground_truth_pairs: Set[tuple]
) -> Dict[str, float]:
    tp = len(predicted_pairs & ground_truth_pairs)
    fp = len(predicted_pairs - ground_truth_pairs)
    fn = len(ground_truth_pairs - predicted_pairs)
    prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * prec * rec) / (prec + rec) if (prec + rec) > 0 else 0.0
    return {
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
    }


def duplicate_split_merge_rates(
    gt_to_pred_global_ids: Dict[str, List[str]],
    pred_to_gt_ids: Dict[str, List[str]],
) -> Dict[str, float]:
    """Compute exact instance-level duplicate, split, and merge error rates.

    - duplicate_rate: extra predicted identities assigned to the same reference GT nucleus
    - split_rate: fraction of reference GT nuclei split into >= 2 predicted global IDs
    - merge_rate: fraction of predicted global IDs merging >= 2 distinct reference GT nuclei
    """
    n_gt = max(1, len(gt_to_pred_global_ids))
    n_pred = max(1, len(pred_to_gt_ids))

    extra_dups = sum(max(0, len(set(preds)) - 1) for preds in gt_to_pred_global_ids.values())
    splits = sum(1 for preds in gt_to_pred_global_ids.values() if len(set(preds)) >= 2)
    merges = sum(1 for gts in pred_to_gt_ids.values() if len(set(gts)) >= 2)

    return {
        "duplicate_instance_rate": round(extra_dups / n_gt, 4),
        "split_instance_rate": round(splits / n_gt, 4),
        "merge_error_rate": round(merges / n_pred, 4),
    }
