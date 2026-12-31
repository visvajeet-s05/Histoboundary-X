"""Pyramidal DeepZoom (DZI) tile serving via OpenSlide, wsidicom, or Pillow fallback.

Includes bounded thread-safe LRU caching for slide dimensions, OpenSlide handles,
and decoded standard images so repeated pan/zoom tile requests finish in milliseconds.
"""

from __future__ import annotations

import io
import math
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, Tuple

from PIL import Image

try:
    import openslide  # type: ignore

    OPENSLIDE_AVAILABLE = True
except Exception:
    openslide = None
    OPENSLIDE_AVAILABLE = False

try:
    from wsidicom import WsiDicom  # type: ignore

    WSIDICOM_AVAILABLE = True
except Exception:
    WsiDicom = None
    WSIDICOM_AVAILABLE = False

_CACHE_LOCK = threading.Lock()
_DIM_CACHE: OrderedDict[Tuple[str, int, int], Tuple[int, int, str]] = OrderedDict()
_OPENSLIDE_CACHE: OrderedDict[str, Any] = OrderedDict()
_PILLOW_CACHE: OrderedDict[Tuple[str, int, int], Image.Image] = OrderedDict()
_MAX_HANDLES = 8
_MAX_PILLOW_BYTES = 64 * 1024 * 1024  # Only cache standard images <= 64 MB uncompressed


def get_tile_engine_status() -> Dict[str, Any]:
    return {
        "openslide": OPENSLIDE_AVAILABLE,
        "wsidicom": WSIDICOM_AVAILABLE,
        "pillow": True,
    }


def _file_cache_key(path: Path) -> Tuple[str, int, int]:
    st = path.stat()
    return (str(path.resolve()), int(st.st_mtime_ns), int(st.st_size))


def _get_openslide_handle(path: Path) -> Any:
    key = str(path.resolve())
    with _CACHE_LOCK:
        handle = _OPENSLIDE_CACHE.get(key)
        if handle is not None:
            _OPENSLIDE_CACHE.move_to_end(key)
            return handle
    handle = openslide.OpenSlide(key)
    with _CACHE_LOCK:
        _OPENSLIDE_CACHE[key] = handle
        while len(_OPENSLIDE_CACHE) > _MAX_HANDLES:
            _, evicted = _OPENSLIDE_CACHE.popitem(last=False)
            try:
                evicted.close()
            except Exception:
                pass
    return handle


def _get_pillow_image(path: Path) -> Image.Image | None:
    key = _file_cache_key(path)
    with _CACHE_LOCK:
        cached = _PILLOW_CACHE.get(key)
        if cached is not None:
            _PILLOW_CACHE.move_to_end(key)
            return cached
    with Image.open(path) as img:
        est_bytes = img.width * img.height * 3
        if est_bytes > _MAX_PILLOW_BYTES:
            return None
        rgb = img.convert("RGB")
        rgb.load()
    with _CACHE_LOCK:
        _PILLOW_CACHE[key] = rgb
        while len(_PILLOW_CACHE) > 4:
            _PILLOW_CACHE.popitem(last=False)
    return rgb


def _open_wsi_dimensions(path: Path) -> Tuple[int, int, str]:
    ck = _file_cache_key(path)
    with _CACHE_LOCK:
        cached = _DIM_CACHE.get(ck)
        if cached is not None:
            _DIM_CACHE.move_to_end(ck)
            return cached

    ext = path.suffix.lower()
    if ext in {".dcm", ".dicom"} and WSIDICOM_AVAILABLE:
        with WsiDicom.open(path.parent) as wsi:
            val = (int(wsi.size.width), int(wsi.size.height), "wsidicom")
    elif ext in {".svs", ".tif", ".tiff", ".btf", ".ndpi"} and OPENSLIDE_AVAILABLE:
        slide = _get_openslide_handle(path)
        w, h = slide.dimensions
        val = (int(w), int(h), "openslide")
    else:
        with Image.open(path) as img:
            val = (int(img.width), int(img.height), "pillow")

    with _CACHE_LOCK:
        _DIM_CACHE[ck] = val
        while len(_DIM_CACHE) > 64:
            _DIM_CACHE.popitem(last=False)
    return val


def build_dzi_descriptor(slide_id: str, path: Path, tile_size: int = 256, overlap: int = 0) -> Dict[str, Any]:
    width, height, engine = _open_wsi_dimensions(path)
    max_level = int(math.ceil(math.log2(max(width, height, 1))))
    return {
        "engine": engine,
        "Image": {
            "xmlns": "http://schemas.microsoft.com/deepzoom/2008",
            "Url": f"/api/slides/{slide_id}/dzi_files/",
            "Format": "jpeg",
            "Overlap": str(overlap),
            "TileSize": str(tile_size),
            "Size": {"Width": str(width), "Height": str(height)},
        },
        "maxLevel": max_level,
    }


def render_dzi_tile(
    path: Path,
    level: int,
    col: int,
    row: int,
    tile_size: int = 256,
    overlap: int = 0,
    fmt: str = "jpeg",
) -> bytes:
    """Render one DeepZoom pyramid tile at (level, col, row) using cached handles."""
    width, height, engine = _open_wsi_dimensions(path)
    max_level = int(math.ceil(math.log2(max(width, height, 1))))
    if level < 0 or level > max_level:
        raise ValueError(f"Level {level} out of bounds [0, {max_level}].")

    scale = 2 ** (max_level - level)
    lvl_w = max(1, int(math.ceil(width / scale)))
    lvl_h = max(1, int(math.ceil(height / scale)))

    x0 = max(0, col * tile_size - overlap)
    y0 = max(0, row * tile_size - overlap)
    x1 = min(lvl_w, (col + 1) * tile_size + overlap)
    y1 = min(lvl_h, (row + 1) * tile_size + overlap)
    if x1 <= x0 or y1 <= y0:
        raise ValueError("Tile coordinates outside image bounds.")

    tw, th = x1 - x0, y1 - y0
    src_x0 = int(x0 * scale)
    src_y0 = int(y0 * scale)
    src_w = min(width - src_x0, int(tw * scale))
    src_h = min(height - src_y0, int(th * scale))

    if engine == "openslide" and OPENSLIDE_AVAILABLE:
        slide = _get_openslide_handle(path)
        best_lvl = slide.get_best_level_for_downsample(scale)
        best_ds = slide.level_downsamples[best_lvl]
        read_w = max(1, int(round(src_w / best_ds)))
        read_h = max(1, int(round(src_h / best_ds)))
        region = slide.read_region((src_x0, src_y0), best_lvl, (read_w, read_h)).convert("RGB")
        if region.size != (tw, th):
            region = region.resize((tw, th), Image.Resampling.BILINEAR)
    elif engine == "wsidicom" and WSIDICOM_AVAILABLE:
        with WsiDicom.open(path.parent) as wsi:
            region = wsi.read_region((src_x0, src_y0), 0, (src_w, src_h)).convert("RGB")
            if region.size != (tw, th):
                region = region.resize((tw, th), Image.Resampling.BILINEAR)
    else:
        cached = _get_pillow_image(path)
        if cached is not None:
            crop = cached.crop((src_x0, src_y0, src_x0 + src_w, src_y0 + src_h))
            region = crop.resize((tw, th), Image.Resampling.BILINEAR) if crop.size != (tw, th) else crop
        else:
            with Image.open(path) as img:
                rgb = img.convert("RGB")
                crop = rgb.crop((src_x0, src_y0, src_x0 + src_w, src_y0 + src_h))
                region = crop.resize((tw, th), Image.Resampling.BILINEAR) if crop.size != (tw, th) else crop

    buf = io.BytesIO()
    if fmt.lower() == "png":
        region.save(buf, format="PNG")
    else:
        region.save(buf, format="JPEG", quality=88)
    return buf.getvalue()
