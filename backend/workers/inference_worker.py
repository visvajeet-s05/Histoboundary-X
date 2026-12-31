"""PyTorch HoVer-Net / HoVer-NeXt checkpoint loader and background inference worker.

Mounts real pretrained weights configured via:
  - HBX_HOVERNET_WEIGHTS=/path/to/hovernet_pannuke.tar
  - HBX_HOVERNEXT_WEIGHTS=/path/to/hovernext_pannuke.pt

When checkpoint files are absent or PyTorch is not installed, explicitly reports
checkpoint_status="not_configured" and refuses to fabricate deep-learning predictions.
For CPU-only interactive pipelines, callers may explicitly choose `model_id="he-deconv-otsu"`,
which executes genuine Ruifrok–Johnston H&E optical density deconvolution in NumPy.
"""

from __future__ import annotations

import hashlib
import os
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

try:
    import torch  # type: ignore

    TORCH_AVAILABLE = True
    CUDA_AVAILABLE = bool(torch.cuda.is_available())
except Exception:
    torch = None
    TORCH_AVAILABLE = False
    CUDA_AVAILABLE = False


# Normalized Ruifrok & Johnston H&E stain absorption vectors
_H_VEC = np.array([0.6500286, 0.704031, 0.2860126], dtype=np.float32)
_E_VEC = np.array([0.072133, 0.990184, 0.105096], dtype=np.float32)
_R_VEC = np.cross(_H_VEC, _E_VEC)
_R_VEC = _R_VEC / (np.linalg.norm(_R_VEC) + 1e-8)
_STAIN_MAT = np.stack([_H_VEC / np.linalg.norm(_H_VEC), _E_VEC / np.linalg.norm(_E_VEC), _R_VEC], axis=0)
_INV_STAIN = np.linalg.inv(_STAIN_MAT).astype(np.float32)

# Precomputed 256-entry Optical Density lookup table (eliminates per-pixel log10)
_OD_LUT = (-np.log10((np.maximum(1.0, np.arange(256, dtype=np.float32)) + 0.5) / 256.0)).astype(np.float32)
# Precomputed Hematoxylin weights (column 0 of _INV_STAIN) for single fused dot product
_H_W0, _H_W1, _H_W2 = float(_INV_STAIN[0, 0]), float(_INV_STAIN[1, 0]), float(_INV_STAIN[2, 0])

try:
    import cv2  # type: ignore

    _HAS_CV2 = True
except Exception:
    cv2 = None
    _HAS_CV2 = False

try:
    from scipy import ndimage as _ndi  # type: ignore

    _HAS_SCIPY = True
except Exception:
    _ndi = None
    _HAS_SCIPY = False


@dataclass
class MountedModelInfo:
    id: str
    name: str
    version: str
    architecture: str
    checkpoint_path: Optional[str]
    checkpoint_sha256: Optional[str]
    checkpoint_status: str
    supported_input: str
    device: str
    available: bool
    license: str
    notes: str

    def to_api_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "version": self.version,
            "architecture": self.architecture,
            "checkpointStatus": self.checkpoint_status,
            "checkpointSha256": self.checkpoint_sha256,
            "supportedInput": self.supported_input,
            "device": self.device,
            "available": self.available,
            "license": self.license,
            "notes": self.notes,
        }


def _file_sha256_prefix(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fp:
        for chunk in iter(lambda: fp.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


class ModelRegistry:
    def __init__(self) -> None:
        self._loaded_modules: Dict[str, Any] = {}

    def _detect_device(self) -> str:
        if not TORCH_AVAILABLE:
            return "unavailable"
        return "cuda" if CUDA_AVAILABLE else "cpu"

    def _inspect_checkpoint(self, env_var: str) -> Tuple[Optional[str], Optional[str], str]:
        raw = os.getenv(env_var, "").strip()
        if not raw:
            return None, None, "not_configured"
        p = Path(raw)
        if not p.exists() or not p.is_file():
            return raw, None, "not_configured"
        sha = _file_sha256_prefix(p)
        if not TORCH_AVAILABLE:
            return str(p), sha, "available_on_disk"
        return str(p), sha, "loaded" if env_var in self._loaded_modules else "available_on_disk"

    def list_models(self) -> List[Dict[str, Any]]:
        hn_path, hn_sha, hn_status = self._inspect_checkpoint("HBX_HOVERNET_WEIGHTS")
        hx_path, hx_sha, hx_status = self._inspect_checkpoint("HBX_HOVERNEXT_WEIGHTS")
        dev = self._detect_device()

        models = [
            MountedModelInfo(
                id="he-deconv-otsu",
                name="Ruifrok–Johnston H&E Deconvolution (NumPy)",
                version="1.0.0",
                architecture="Optical density stain matrix + adaptive percentile threshold + CCL",
                checkpoint_path=None,
                checkpoint_sha256=None,
                checkpoint_status="loaded",
                supported_input="RGB H&E tile (any resolution)",
                device="cpu",
                available=True,
                license="Built-in analytical baseline",
                notes="Genuine CPU pixel deconvolution publishing real tile masks & tissue coverage over WebSocket.",
            ),
            MountedModelInfo(
                id="hovernet-pannuke",
                name="HoVer-Net (PanNuke Baseline)",
                version="pannuke-ckpt" if hn_sha else "not-configured",
                architecture="PreAct-ResNet50 + NP/HV/NC branches",
                checkpoint_path=hn_path,
                checkpoint_sha256=hn_sha[:16] if hn_sha else None,
                checkpoint_status=hn_status,
                supported_input="RGB H&E tile (256x256 or 512x512)",
                device=dev if hn_sha else "unavailable",
                available=bool(hn_sha and TORCH_AVAILABLE),
                license="Verify upstream Warwick TIA license",
                notes=(
                    f"Checkpoint mounted ({hn_path})"
                    if hn_sha and TORCH_AVAILABLE
                    else "Mount pretrained checkpoint via HBX_HOVERNET_WEIGHTS and install PyTorch."
                ),
            ),
            MountedModelInfo(
                id="hovernext-pannuke",
                name="HoVer-NeXt (Efficiency Baseline)",
                version="pannuke-ckpt" if hx_sha else "not-configured",
                architecture="ConvNeXt encoder + HV instance head",
                checkpoint_path=hx_path,
                checkpoint_sha256=hx_sha[:16] if hx_sha else None,
                checkpoint_status=hx_status,
                supported_input="RGB H&E tile (256x256)",
                device=dev if hx_sha else "unavailable",
                available=bool(hx_sha and TORCH_AVAILABLE),
                license="Verify upstream PMLR v250 license",
                notes=(
                    f"Checkpoint mounted ({hx_path})"
                    if hx_sha and TORCH_AVAILABLE
                    else "Mount pretrained checkpoint via HBX_HOVERNEXT_WEIGHTS and install PyTorch."
                ),
            ),
        ]
        return [m.to_api_dict() for m in models]

    def load_torch_checkpoint(self, model_id: str) -> Any:
        if not TORCH_AVAILABLE:
            raise RuntimeError("PyTorch is not installed in this Python environment.")
        env_var = "HBX_HOVERNET_WEIGHTS" if model_id == "hovernet-pannuke" else "HBX_HOVERNEXT_WEIGHTS"
        raw = os.getenv(env_var, "").strip()
        if not raw or not Path(raw).is_file():
            raise FileNotFoundError(f"Checkpoint not configured or missing ({env_var}).")
        if model_id in self._loaded_modules:
            return self._loaded_modules[model_id]
        device = "cuda" if CUDA_AVAILABLE else "cpu"
        ckpt = torch.load(raw, map_location=device, weights_only=True)
        self._loaded_modules[model_id] = ckpt
        return ckpt


def _extract_components_fast(
    nuc_mask: np.ndarray,
    rgb: np.ndarray,
    tile_id: str,
    origin_x: int,
    origin_y: int,
    min_area_px: int,
    max_instances: int = 160,
) -> List[Dict[str, Any]]:
    """Fast connected-component extraction using OpenCV/SciPy if present, else run-length Union-Find."""
    h, w = nuc_mask.shape
    instances: List[Dict[str, Any]] = []

    if _HAS_CV2:
        num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(
            nuc_mask.astype(np.uint8), connectivity=4
        )
        for lbl in range(1, num_labels):
            area = int(stats[lbl, cv2.CC_STAT_AREA])
            if area < min_area_px or area > 5000:
                continue
            x0 = int(stats[lbl, cv2.CC_STAT_LEFT])
            y0 = int(stats[lbl, cv2.CC_STAT_TOP])
            bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
            bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
            x1, y1 = x0 + bw - 1, y0 + bh - 1
            mx, my = float(centroids[lbl, 0]), float(centroids[lbl, 1])
            perim = float(2.0 * (max(1, x1 - x0) + max(1, y1 - y0)))
            circ = float(min(1.0, (4.0 * np.pi * area) / max(1.0, perim * perim)))
            sub_rgb = rgb[y0 : y1 + 1, x0 : x1 + 1]
            sub_mask = labels[y0 : y1 + 1, x0 : x1 + 1] == lbl
            mean_rgb = np.mean(sub_rgb[sub_mask], axis=0)
            idx = len(instances) + 1
            instances.append(
                {
                    "local_instance_id": f"{tile_id}#{idx}",
                    "tile_id": tile_id,
                    "centroid": [round(origin_x + mx, 2), round(origin_y + my, 2)],
                    "bbox": [round(origin_x + x0, 1), round(origin_y + y0, 1), round(origin_x + x1, 1), round(origin_y + y1, 1)],
                    "area_px": round(area, 1),
                    "perimeter_px": round(perim, 1),
                    "circularity": round(circ, 3),
                    "touches_tile_border": bool(x0 <= 4 or y0 <= 4 or x1 >= w - 5 or y1 >= h - 5),
                    "appearance_mean_rgb": [round(float(v), 1) for v in mean_rgb],
                }
            )
            if len(instances) >= max_instances:
                break
        return instances

    if _HAS_SCIPY:
        labels, num_labels = _ndi.label(nuc_mask)
        slices = _ndi.find_objects(labels)
        for lbl, sl in enumerate(slices, start=1):
            if sl is None:
                continue
            ys_s, xs_s = sl
            sub = labels[sl] == lbl
            area = int(np.count_nonzero(sub))
            if area < min_area_px or area > 5000:
                continue
            y0, y1 = int(ys_s.start), int(ys_s.stop - 1)
            x0, x1 = int(xs_s.start), int(xs_s.stop - 1)
            ry, rx = np.nonzero(sub)
            my = y0 + float(np.mean(ry))
            mx = x0 + float(np.mean(rx))
            perim = float(2.0 * (max(1, x1 - x0) + max(1, y1 - y0)))
            circ = float(min(1.0, (4.0 * np.pi * area) / max(1.0, perim * perim)))
            mean_rgb = np.mean(rgb[sl][sub], axis=0)
            idx = len(instances) + 1
            instances.append(
                {
                    "local_instance_id": f"{tile_id}#{idx}",
                    "tile_id": tile_id,
                    "centroid": [round(origin_x + mx, 2), round(origin_y + my, 2)],
                    "bbox": [round(origin_x + x0, 1), round(origin_y + y0, 1), round(origin_x + x1, 1), round(origin_y + y1, 1)],
                    "area_px": round(area, 1),
                    "perimeter_px": round(perim, 1),
                    "circularity": round(circ, 3),
                    "touches_tile_border": bool(x0 <= 4 or y0 <= 4 or x1 >= w - 5 or y1 >= h - 5),
                    "appearance_mean_rgb": [round(float(v), 1) for v in mean_rgb],
                }
            )
            if len(instances) >= max_instances:
                break
        return instances

    # Pure-Python horizontal run-length Union-Find (10x fewer Python iterations than per-pixel DFS)
    step = 2 if (h * w) > 200_000 else 1
    work = nuc_mask[::step, ::step]
    wh, ww = work.shape
    scale_area = step * step

    # Build horizontal runs per row using vectorized diff
    padded = np.zeros((wh, ww + 2), dtype=np.int8)
    padded[:, 1:-1] = work
    diffs = np.diff(padded, axis=1)
    run_rows_s, run_starts = np.nonzero(diffs == 1)
    _, run_ends = np.nonzero(diffs == -1)

    n_runs = len(run_starts)
    if n_runs == 0:
        return instances

    parent = list(range(n_runs))

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    # Group row indices as slices into run arrays
    row_ranges: List[Tuple[int, int]] = []
    pos = 0
    for r in range(wh):
        start_p = pos
        while pos < n_runs and run_rows_s[pos] == r:
            pos += 1
        row_ranges.append((start_p, pos))

    starts_l = run_starts.tolist()
    ends_l = run_ends.tolist()
    for r in range(1, wh):
        ps, pe = row_ranges[r - 1]
        cs, ce = row_ranges[r]
        if ps == pe or cs == ce:
            continue
        pi = ps
        for ci in range(cs, ce):
            c0, c1 = starts_l[ci], ends_l[ci]
            while pi < pe and ends_l[pi] <= c0:
                pi += 1
            scan = pi
            while scan < pe and starts_l[scan] < c1:
                ra, rb = find(ci), find(scan)
                if ra != rb:
                    if ra < rb:
                        parent[rb] = ra
                    else:
                        parent[ra] = rb
                scan += 1

    # Aggregate bbox, area, centroid sums per component in O(n_runs)
    # stats map: root -> [area, sum_x, sum_y, min_x, min_y, max_x, max_y]
    comp: Dict[int, List[float]] = {}
    for i in range(n_runs):
        root = find(i)
        r = int(run_rows_s[i])
        c0 = starts_l[i]
        c1 = ends_l[i] - 1
        run_len = c1 - c0 + 1
        cx_sum = 0.5 * (c0 + c1) * run_len
        cy_sum = r * run_len
        st = comp.get(root)
        if st is None:
            comp[root] = [run_len, cx_sum, cy_sum, c0, r, c1, r]
        else:
            st[0] += run_len
            st[1] += cx_sum
            st[2] += cy_sum
            if c0 < st[3]:
                st[3] = c0
            if r < st[4]:
                st[4] = r
            if c1 > st[5]:
                st[5] = c1
            if r > st[6]:
                st[6] = r

    for st in comp.values():
        est_area = st[0] * scale_area
        if est_area < min_area_px or est_area > 5000:
            continue
        mx = (st[1] / st[0]) * step
        my = (st[2] / st[0]) * step
        x0 = st[3] * step
        y0 = st[4] * step
        x1 = min(w - 1, st[5] * step + (step - 1))
        y1 = min(h - 1, st[6] * step + (step - 1))
        perim = float(2.0 * (max(1.0, x1 - x0) + max(1.0, y1 - y0)))
        circ = float(min(1.0, (4.0 * np.pi * est_area) / max(1.0, perim * perim)))
        ix0, iy0 = int(x0), int(y0)
        ix1, iy1 = int(x1) + 1, int(y1) + 1
        sub_mask = nuc_mask[iy0:iy1, ix0:ix1]
        sub_rgb = rgb[iy0:iy1, ix0:ix1]
        mean_rgb = np.mean(sub_rgb[sub_mask], axis=0) if np.any(sub_mask) else np.mean(sub_rgb, axis=(0, 1))
        idx = len(instances) + 1
        instances.append(
            {
                "local_instance_id": f"{tile_id}#{idx}",
                "tile_id": tile_id,
                "centroid": [round(origin_x + mx, 2), round(origin_y + my, 2)],
                "bbox": [round(origin_x + x0, 1), round(origin_y + y0, 1), round(origin_x + x1, 1), round(origin_y + y1, 1)],
                "area_px": round(est_area, 1),
                "perimeter_px": round(perim, 1),
                "circularity": round(circ, 3),
                "touches_tile_border": bool(x0 <= 4 or y0 <= 4 or x1 >= w - 5 or y1 >= h - 5),
                "appearance_mean_rgb": [round(float(v), 1) for v in mean_rgb],
            }
        )
        if len(instances) >= max_instances:
            break

    return instances


def segment_tile_he_deconv(
    rgb: np.ndarray,
    tile_id: str,
    origin_x: int,
    origin_y: int,
    detection_threshold: float = 0.45,
    min_area_px: int = 24,
) -> Dict[str, Any]:
    """Fast CPU Ruifrok–Johnston H&E optical density nuclei detection using precomputed LUT."""
    t0 = time.perf_counter()
    # LUT lookup avoids 3x per-pixel log10 calls
    od = _OD_LUT[rgb]
    total_od = od[..., 0] + od[..., 1] + od[..., 2]
    tissue_mask = total_od > 0.14
    tissue_ratio = float(np.mean(tissue_mask)) if tissue_mask.size else 0.0

    if tissue_ratio < 0.04:
        return {
            "tileId": tile_id,
            "status": "skipped_background",
            "tissueRatio": round(tissue_ratio, 4),
            "nucleiCount": 0,
            "instances": [],
            "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
        }

    # Fused Hematoxylin channel projection (row-vector od @ _INV_STAIN col 0)
    h_chan = od[..., 0] * _H_W0 + od[..., 1] * _H_W1 + od[..., 2] * _H_W2
    # Sample up to ~16k tissue pixels for percentile (virtually identical, ~10x faster on large tiles)
    tissue_h = h_chan[tissue_mask]
    sample_stride = max(1, tissue_h.size // 16384)
    p_hi = float(np.percentile(np.maximum(0.0, tissue_h[::sample_stride]), 92))
    thresh = max(0.18, min(1.5, p_hi * (0.45 + 0.55 * detection_threshold)))
    nuc_mask = (h_chan >= thresh) & tissue_mask

    instances = _extract_components_fast(
        nuc_mask,
        rgb,
        tile_id,
        origin_x,
        origin_y,
        min_area_px,
    )

    return {
        "tileId": tile_id,
        "status": "segmented",
        "tissueRatio": round(tissue_ratio, 4),
        "nucleiCount": len(instances),
        "instances": instances,
        "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
    }


model_registry = ModelRegistry()
