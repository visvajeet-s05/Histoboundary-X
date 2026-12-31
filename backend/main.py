"""HistoBoundary-X Authoritative Python FastAPI Backend.

Features:
- SQLAlchemy ORM persistence (MySQL via PyMySQL with SQLite fallback) + Alembic migrations.
- Real-time WebSocket chunked whole-slide tile streaming (`WS /ws/tiles/{job_id}`).
- HoVer-Net / HoVer-NeXt PyTorch checkpoint registry + live CPU H&E deconvolution worker.
- Native Aperio SVS / TIFF / BigTIFF & DICOM-PS3 header inspection and pyramid extraction.
- DeepZoom (DZI) pyramidal tile serving via OpenSlide / wsidicom / Pillow fallback.
"""

from __future__ import annotations

import asyncio
import ctypes
import hashlib
import os
import sys
import time
import uuid
from contextlib import asynccontextmanager
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncGenerator, Dict, List, Optional, Set

import numpy as np
from fastapi import Depends, FastAPI, File, HTTPException, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.database import (
    ExperimentRecord,
    JobRecord,
    ReconciliationArtifactRecord,
    SlideRecord,
    TileResultRecord,
    db_manager,
)
from backend.tile_server import build_dzi_descriptor, get_tile_engine_status, render_dzi_tile
from backend.workers.inference_worker import model_registry, segment_tile_he_deconv

try:
    from research.tile_matching.reconciler import LocalInstance, ReconciliationConfig, reconcile_instances

    RESEARCH_ENGINE_AVAILABLE = True
except Exception:
    RESEARCH_ENGINE_AVAILABLE = False

try:
    from research.wsi_headers import inspect_wsi_header

    WSI_HEADER_PARSER_AVAILABLE = True
except Exception:
    WSI_HEADER_PARSER_AVAILABLE = False

STORAGE_DIR = Path(os.getenv("HBX_STORAGE_DIR", "./data/slides"))
STORAGE_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {
    ".svs": "SVS",
    ".tif": "TIFF",
    ".tiff": "TIFF",
    ".btf": "BIGTIFF",
    ".ndpi": "NDPI",
    ".dcm": "DICOM",
    ".dicom": "DICOM",
    ".png": "PNG",
    ".jpg": "JPEG",
    ".jpeg": "JPEG",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def utc_now_dt() -> datetime:
    return datetime.now(timezone.utc)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    db_manager.initialize()
    yield


app = FastAPI(
    title="HistoBoundary-X Research Engine",
    version="0.2.0",
    description="Authoritative Python FastAPI backend for whole-slide nuclei instance reconciliation.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("HBX_CORS_ORIGINS", "*").split(","),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    yield from db_manager.get_session()


# --- WebSocket Hub ---


class TileStreamHub:
    def __init__(self) -> None:
        self._channels: Dict[str, Set[WebSocket]] = {}

    async def connect(self, job_id: str, ws: WebSocket) -> None:
        await ws.accept()
        self._channels.setdefault(job_id, set()).add(ws)

    def disconnect(self, job_id: str, ws: WebSocket) -> None:
        if job_id in self._channels:
            self._channels[job_id].discard(ws)
            if not self._channels[job_id]:
                del self._channels[job_id]

    async def broadcast(self, job_id: str, payload: Dict[str, Any]) -> None:
        targets = list(self._channels.get(job_id, set())) + list(self._channels.get("live", set()))
        seen = set()
        for ws in targets:
            if id(ws) in seen:
                continue
            seen.add(id(ws))
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(job_id, ws)
                self.disconnect("live", ws)


TILE_STREAM_HUB = TileStreamHub()


# --- Schemas ---


class ExperimentCreatePayload(BaseModel):
    name: str = Field(min_length=1)
    description: str = ""
    config: Dict[str, Any]


class StreamJobPayload(BaseModel):
    slideId: str = "active-slide"
    modelId: str = "he-deconv-otsu"
    tileSize: int = Field(default=384, ge=64, le=2048)
    overlapPx: int = Field(default=64, ge=0, le=512)
    widthPx: int = Field(default=1200, ge=64)
    heightPx: int = Field(default=900, ge=64)
    detectionThreshold: float = Field(default=0.45, ge=0.05, le=0.95)
    minNucleusAreaPx: int = Field(default=24, ge=10, le=2000)


class SyncInstancePayload(BaseModel):
    local_instance_id: str
    tile_id: str
    tile_row: int = 0
    tile_col: int = 0
    centroid: List[float] = Field(min_length=2, max_length=2)
    bbox: List[float] = Field(min_length=4, max_length=4)
    area_px: float
    perimeter_px: float
    circularity: float = 0.85
    touches_tile_border: bool = False
    appearance_mean_rgb: Optional[List[float]] = None


class SyncReconciliationPayload(BaseModel):
    slideId: Optional[str] = None
    instances: List[SyncInstancePayload]
    config: Dict[str, Any] = Field(default_factory=dict)


# --- Health & System ---


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {"status": "ok", "version": app.version, "dbDialect": db_manager.dialect}


@app.get("/api/system/status")
def system_status() -> Dict[str, Any]:
    db_info = db_manager.status_summary()
    tile_engines = get_tile_engine_status()
    models = model_registry.list_models()
    any_torch_ready = any(m["available"] and m["id"] != "he-deconv-otsu" for m in models)
    return {
        "connected": True,
        "baseUrl": "",
        "apiVersion": app.version,
        "lastCheckedAt": utc_now_iso(),
        "latencyMs": 0,
        "services": {
            "api": {"name": "FastAPI Gateway", "available": True, "detail": f"Running v{app.version}"},
            "database": {
                "name": db_info.get("name", "Database"),
                "available": db_info["available"],
                "detail": db_info["detail"],
            },
            "worker": {
                "name": "Inference & Tile Worker",
                "available": True,
                "detail": "PyTorch + NumPy H&E worker ready · WS /ws/tiles/{job_id}",
            },
            "models": {
                "name": "Model Registry",
                "available": True,
                "detail": (
                    "PyTorch GPU checkpoint mounted"
                    if any_torch_ready
                    else "CPU H&E deconvolution ready (mount HoVer-Net weights for GPU)"
                ),
            },
            "storage": {
                "name": "Slide Storage & Tile Engine",
                "available": True,
                "detail": f"openslide={tile_engines['openslide']} · wsidicom={tile_engines['wsidicom']} · dir={STORAGE_DIR}",
            },
        },
        "supportedFormats": sorted(set(ALLOWED_EXTENSIONS.values())),
        "errorMessage": None,
    }


@app.get("/api/research/status")
def research_status() -> Dict[str, Any]:
    return {
        "reconcilerAvailable": RESEARCH_ENGINE_AVAILABLE,
        "wsiHeaderParserAvailable": WSI_HEADER_PARSER_AVAILABLE,
        "tileEngines": get_tile_engine_status(),
        "database": db_manager.status_summary(),
        "modules": [
            "research.tile_matching.reconciler",
            "research.boundary_refinement.refiner",
            "research.uncertainty.calibration",
            "research.evaluation.metrics",
            "research.wsi_headers",
        ],
    }


@app.get("/api/models")
def list_models() -> List[Dict[str, Any]]:
    return model_registry.list_models()


@app.get("/api/models/{model_id}")
def get_model(model_id: str) -> Dict[str, Any]:
    for m in model_registry.list_models():
        if m["id"] == model_id:
            return m
    raise HTTPException(status_code=404, detail=f"Model '{model_id}' not found.")


# --- Slides & Native WSI Header / DZI Pyramid Endpoints ---


@app.get("/api/slides")
def list_slides(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    rows = db.query(SlideRecord).order_by(SlideRecord.registered_at.desc()).all()
    return [r.to_api_dict() for r in rows]


@app.get("/api/slides/{slide_id}")
def get_slide(slide_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    row = db.get(SlideRecord, slide_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Slide '{slide_id}' not found.")
    return row.to_api_dict()


@app.get("/api/slides/{slide_id}/metadata")
def get_slide_metadata(slide_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    row = db.get(SlideRecord, slide_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Slide '{slide_id}' not found.")
    return row.metadata_json or {}


@app.get("/api/slides/{slide_id}/tiles")
def get_slide_tiles(slide_id: str, db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    if not db.get(SlideRecord, slide_id):
        raise HTTPException(status_code=404, detail=f"Slide '{slide_id}' not found.")
    rows = (
        db.query(TileResultRecord)
        .filter(TileResultRecord.slide_id == slide_id)
        .order_by(TileResultRecord.id.asc())
        .all()
    )
    return [
        {
            "tileId": r.tile_id,
            "slideId": r.slide_id,
            "jobId": r.job_id,
            "row": r.row_idx,
            "col": r.col_idx,
            "x": r.origin_x,
            "y": r.origin_y,
            "width": r.width,
            "height": r.height,
            "status": r.status,
            "rawInstanceCount": r.nuclei_count,
            "tissueRatio": r.tissue_ratio,
            "processingMs": r.latency_ms,
        }
        for r in rows
    ]


@app.delete("/api/slides/{slide_id}")
def delete_slide(slide_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    row = db.get(SlideRecord, slide_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Slide '{slide_id}' not found.")
    if row.storage_path:
        p = Path(row.storage_path)
        if p.is_file() and STORAGE_DIR.resolve() in p.resolve().parents:
            p.unlink(missing_ok=True)
    db.delete(row)
    db.commit()
    return {"ok": True, "id": slide_id}


@app.post("/api/slides/upload")
async def upload_slide(file: UploadFile = File(...), db: Session = Depends(get_db)) -> Dict[str, Any]:
    filename = Path(file.filename or "unnamed").name
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported extension '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS.keys())}",
        )

    slide_id = f"slide-{uuid.uuid4().hex[:10]}"
    dest = STORAGE_DIR / f"{slide_id}{ext}"
    hasher = hashlib.sha256()
    size = 0

    with dest.open("wb") as out:
        while chunk := await file.read(1024 * 1024):
            hasher.update(chunk)
            size += len(chunk)
            out.write(chunk)

    digest = hasher.hexdigest()
    dup = db.query(SlideRecord.id).filter(SlideRecord.sha256 == digest).first()

    width_px: Optional[int] = None
    height_px: Optional[int] = None
    header_meta: Dict[str, Any] = {}
    if ALLOWED_EXTENSIONS[ext] in {"SVS", "TIFF", "BIGTIFF", "DICOM"} and WSI_HEADER_PARSER_AVAILABLE:
        try:
            header_meta = inspect_wsi_header(dest)
            width_px = header_meta.get("widthPx")
            height_px = header_meta.get("heightPx")
        except Exception as exc:
            header_meta = {"headerParsed": False, "warnings": [f"Header parse warning: {exc}"]}
    elif ALLOWED_EXTENSIONS[ext] in {"PNG", "JPEG"}:
        try:
            with Image.open(dest) as img:
                width_px, height_px = img.size
        except Exception:
            pass

    meta_json = {
        "widthPx": width_px,
        "heightPx": height_px,
        "micronsPerPixelX": header_meta.get("micronsPerPixelX"),
        "micronsPerPixelY": header_meta.get("micronsPerPixelY"),
        "magnification": header_meta.get("magnification"),
        "pyramidLevels": header_meta.get("pyramidLevels"),
        "colorSpace": header_meta.get("colorSpace") or ("sRGB" if ALLOWED_EXTENSIONS[ext] in {"PNG", "JPEG"} else None),
        "vendor": header_meta.get("vendor"),
        "sha256": digest,
        "fileSizeBytes": size,
        "tissueCoverageRatio": None,
        "headerFormat": header_meta.get("headerFormat") or ALLOWED_EXTENSIONS[ext],
        "headerParsed": header_meta.get("headerParsed", ALLOWED_EXTENSIONS[ext] in {"PNG", "JPEG"}),
        "pyramid": header_meta.get("pyramid", []),
        "svsHeader": header_meta.get("svsHeader"),
        "dicomHeader": header_meta.get("dicomHeader"),
        "warnings": header_meta.get("warnings", []),
    }

    record = SlideRecord(
        id=slide_id,
        filename=filename,
        display_name=Path(filename).stem,
        dataset_id="uploaded",
        format=ALLOWED_EXTENSIONS[ext],
        organ=None,
        stain="H&E",
        registered_at=utc_now_dt(),
        status="indexed",
        source_type="backend",
        is_demo=False,
        storage_path=str(dest),
        sha256=digest,
        image_url=f"/api/slides/{slide_id}/tile-source" if width_px else None,
        thumbnail_url=f"/api/slides/{slide_id}/dzi_files/0/0_0.jpeg" if width_px else None,
        duplicate_of_slide_id=dup[0] if dup else None,
        metadata_json=meta_json,
        available_layers={
            "original": width_px is not None,
            "tissueMask": False,
            "tileGrid": width_px is not None,
            "rawPredictions": False,
            "reconciledMasks": False,
            "boundaryRefinement": False,
            "uncertaintyMap": False,
        },
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record.to_api_dict()


@app.post("/api/slides/inspect-header")
async def inspect_slide_header_upload(file: UploadFile = File(...)) -> Dict[str, Any]:
    if not WSI_HEADER_PARSER_AVAILABLE:
        raise HTTPException(status_code=503, detail="research.wsi_headers module unavailable.")
    filename = Path(file.filename or "unnamed").name
    ext = Path(filename).suffix.lower()
    tmp = STORAGE_DIR / f"_hdr_{uuid.uuid4().hex[:8]}{ext}"
    try:
        written = 0
        with tmp.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                out.write(chunk)
                written += len(chunk)
                if written >= 8 * 1024 * 1024:
                    break
        return inspect_wsi_header(tmp)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        if tmp.exists():
            tmp.unlink(missing_ok=True)


@app.get("/api/slides/{slide_id}/tile-source")
def get_slide_tile_source(slide_id: str, tile_size: int = 256, overlap: int = 0, db: Session = Depends(get_db)) -> Dict[str, Any]:
    slide = db.get(SlideRecord, slide_id)
    if not slide or not slide.storage_path or not Path(slide.storage_path).is_file():
        raise HTTPException(status_code=404, detail=f"Slide '{slide_id}' or storage file not found.")
    try:
        return build_dzi_descriptor(slide_id, Path(slide.storage_path), tile_size=tile_size, overlap=overlap)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Unable to build DZI descriptor: {exc}") from exc


@app.get("/api/slides/{slide_id}/dzi_files/{level}/{col}_{row}.{fmt}")
def get_dzi_tile(
    slide_id: str,
    level: int,
    col: int,
    row: int,
    fmt: str = "jpeg",
    tile_size: int = 256,
    overlap: int = 0,
    db: Session = Depends(get_db),
) -> Response:
    slide = db.get(SlideRecord, slide_id)
    if not slide or not slide.storage_path or not Path(slide.storage_path).is_file():
        raise HTTPException(status_code=404, detail="Slide file not found.")
    try:
        data = render_dzi_tile(Path(slide.storage_path), level, col, row, tile_size=tile_size, overlap=overlap, fmt=fmt)
        media = "image/png" if fmt.lower() == "png" else "image/jpeg"
        return Response(content=data, media_type=media, headers={"Cache-Control": "public, max-age=3600"})
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Tile rendering failed: {exc}") from exc


# --- Async Chunked Tile Worker & WebSocket Telemetry ---


def _build_tile_plan(slide_id: str, width_px: int, height_px: int, tile_size: int, overlap_px: int) -> List[Dict[str, Any]]:
    stride = max(16, tile_size - overlap_px)
    xs: List[int] = []
    x = 0
    while x < width_px:
        xs.append(x)
        if x + tile_size >= width_px:
            break
        x += stride
    ys: List[int] = []
    y = 0
    while y < height_px:
        ys.append(y)
        if y + tile_size >= height_px:
            break
        y += stride
    tiles: List[Dict[str, Any]] = []
    for r, oy in enumerate(ys):
        for c, ox in enumerate(xs):
            tiles.append(
                {
                    "tileId": f"T{r:02d}_{c:02d}",
                    "slideId": slide_id,
                    "row": r,
                    "col": c,
                    "x": ox,
                    "y": oy,
                    "width": min(tile_size, width_px - ox),
                    "height": min(tile_size, height_px - oy),
                }
            )
    return tiles


def _process_rss_mb() -> float:
    """Zero-overhead process RSS memory readout (replaces global tracemalloc leak)."""
    try:
        if sys.platform == "win32":
            class _PMC(ctypes.Structure):
                _fields_ = [
                    ("cb", ctypes.c_ulong),
                    ("PageFaultCount", ctypes.c_ulong),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]
            pmc = _PMC()
            pmc.cb = ctypes.sizeof(_PMC)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            if ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(pmc), pmc.cb):
                return round(pmc.WorkingSetSize / (1024 * 1024), 1)
        else:
            import resource
            rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
            return round(rss / 1024.0, 1) if sys.platform == "linux" else round(rss / (1024 * 1024), 1)
    except Exception:
        pass
    return 0.0


async def _run_chunked_tile_stream(job_id: str, payload: StreamJobPayload) -> None:
    assert db_manager.SessionLocal is not None
    slide_path: Optional[Path] = None
    with db_manager.SessionLocal() as db:
        slide = db.get(SlideRecord, payload.slideId)
        if slide and slide.storage_path and Path(slide.storage_path).is_file():
            slide_path = Path(slide.storage_path)

    img_rgb: Optional[np.ndarray] = None
    if slide_path is not None and slide_path.suffix.lower() in {".png", ".jpg", ".jpeg", ".tif", ".tiff"}:
        try:
            with Image.open(slide_path) as im:
                img_rgb = np.array(im.convert("RGB"))
        except Exception:
            img_rgb = None

    width_px = int(img_rgb.shape[1]) if img_rgb is not None else payload.widthPx
    height_px = int(img_rgb.shape[0]) if img_rgb is not None else payload.heightPx
    tiles = _build_tile_plan(payload.slideId, width_px, height_px, payload.tileSize, payload.overlapPx)
    total = len(tiles)
    started = time.perf_counter()

    await TILE_STREAM_HUB.broadcast(
        job_id,
        {
            "event": "job_started",
            "jobId": job_id,
            "slideId": payload.slideId,
            "stage": f"Initialized worker ({payload.modelId}) for {total} tiles",
            "progressPct": 0,
            "completedTiles": 0,
            "totalTiles": total,
            "nucleiSoFar": 0 if img_rgb is not None else None,
            "source": "fastapi_ws",
            "timestamp": utc_now_iso(),
        },
    )

    latencies: List[float] = []
    nuclei_total = 0
    pending_rows: List[TileResultRecord] = []
    commit_batch = 8

    # Keep a single DB session across the job & batch-commit tile rows
    with db_manager.SessionLocal() as db:
        for idx, t in enumerate(tiles, start=1):
            if idx == 1 or idx % commit_batch == 0:
                job_check = db.get(JobRecord, job_id)
                if job_check and job_check.status == "cancelled":
                    if pending_rows:
                        db.add_all(pending_rows)
                        db.commit()
                    await TILE_STREAM_HUB.broadcast(
                        job_id,
                        {
                            "event": "job_cancelled",
                            "jobId": job_id,
                            "stage": "Cancelled by user",
                            "source": "fastapi_ws",
                            "timestamp": utc_now_iso(),
                        },
                    )
                    return

            t0 = time.perf_counter()
            nuclei_count: Optional[int] = None
            tissue_ratio: Optional[float] = None
            tile_status = "queued"
            instances: Optional[List[Dict[str, Any]]] = None

            if img_rgb is not None and payload.modelId == "he-deconv-otsu":
                crop = img_rgb[t["y"] : t["y"] + t["height"], t["x"] : t["x"] + t["width"]]
                seg = await asyncio.to_thread(
                    segment_tile_he_deconv,
                    crop,
                    t["tileId"],
                    t["x"],
                    t["y"],
                    payload.detectionThreshold,
                    payload.minNucleusAreaPx,
                )
                nuclei_count = int(seg["nucleiCount"])
                nuclei_total += nuclei_count
                tissue_ratio = float(seg["tissueRatio"])
                tile_status = str(seg["status"])
                instances = seg["instances"]
                elapsed_tile_ms = float(seg["latencyMs"])
            else:
                await asyncio.sleep(0)
                elapsed_tile_ms = round((time.perf_counter() - t0) * 1000.0, 2)

            latencies.append(elapsed_tile_ms)
            total_elapsed = max(0.001, time.perf_counter() - started)
            throughput = round(idx / total_elapsed, 2)
            avg_lat = round(sum(latencies) / len(latencies), 2)
            eta = round(max(0, total - idx) / max(0.01, throughput), 2)
            peak_mb = _process_rss_mb()
            pct = round((idx / max(1, total)) * 100)

            pending_rows.append(
                TileResultRecord(
                    job_id=job_id,
                    slide_id=payload.slideId,
                    tile_id=t["tileId"],
                    row_idx=t["row"],
                    col_idx=t["col"],
                    origin_x=t["x"],
                    origin_y=t["y"],
                    width=t["width"],
                    height=t["height"],
                    status=tile_status,
                    nuclei_count=nuclei_count,
                    latency_ms=elapsed_tile_ms,
                    tissue_ratio=tissue_ratio,
                    instances_json=instances,
                )
            )
            if len(pending_rows) >= commit_batch or idx == total:
                db.add_all(pending_rows)
                pending_rows.clear()
                job = db.get(JobRecord, job_id)
                if job:
                    job.status = "running" if idx < total else "completed"
                    job.stage = (
                        f"Processed tile {t['tileId']} ({idx}/{total})"
                        if idx < total
                        else f"Completed {total} tiles" + (f" ({nuclei_total} local nuclei)" if img_rgb is not None else "")
                    )
                    job.progress_pct = float(pct) if idx < total else 100.0
                    job.completed_units = idx
                    job.total_units = total
                    if idx == total:
                        job.ended_at = utc_now_dt()
                db.commit()

            await TILE_STREAM_HUB.broadcast(
                job_id,
                {
                    "event": "tile_chunk",
                    "jobId": job_id,
                    "slideId": payload.slideId,
                    "stage": f"Tile {t['tileId']} ({tile_status})" + (f" · {nuclei_count} nuclei" if nuclei_count is not None else " · waiting for PyTorch weights"),
                    "progressPct": pct,
                    "completedTiles": idx,
                    "totalTiles": total,
                    "nucleiSoFar": nuclei_total if img_rgb is not None else None,
                    "throughputTilesPerSec": throughput,
                    "avgLatencyMs": avg_lat,
                    "peakMemoryMb": peak_mb,
                    "etaSeconds": eta,
                    "source": "fastapi_ws",
                    "chunk": {
                        "chunkIndex": idx,
                        "totalChunks": total,
                        "tileId": t["tileId"],
                        "row": t["row"],
                        "col": t["col"],
                        "x": t["x"],
                        "y": t["y"],
                        "width": t["width"],
                        "height": t["height"],
                        "status": tile_status,
                        "latencyMs": elapsed_tile_ms,
                        "nucleiDetected": nuclei_count,
                        "tissueRatio": tissue_ratio,
                        "memoryMb": peak_mb,
                        "throughputTilesPerSec": throughput,
                        "progressPct": pct,
                        "etaSeconds": eta,
                        "timestamp": utc_now_iso(),
                    },
                    "timestamp": utc_now_iso(),
                },
            )

    await TILE_STREAM_HUB.broadcast(
        job_id,
        {
            "event": "job_completed",
            "jobId": job_id,
            "slideId": payload.slideId,
            "stage": f"Streamed & persisted {total} tiles",
            "progressPct": 100,
            "completedTiles": total,
            "totalTiles": total,
            "nucleiSoFar": nuclei_total if img_rgb is not None else None,
            "source": "fastapi_ws",
            "timestamp": utc_now_iso(),
        },
    )


@app.post("/api/segmentation/stream-jobs")
async def create_stream_job(payload: StreamJobPayload, db: Session = Depends(get_db)) -> Dict[str, Any]:
    job_id = f"wsjob-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    slide_ref = db.get(SlideRecord, payload.slideId)
    rec = JobRecord(
        job_id=job_id,
        type="segmentation",
        slide_id=slide_ref.id if slide_ref else None,
        status="running",
        stage="Initializing WebSocket chunked tile stream",
        progress_pct=0.0,
        completed_units=0,
        total_units=0,
        started_at=utc_now_dt(),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    asyncio.create_task(_run_chunked_tile_stream(job_id, payload))
    return rec.to_api_dict()


@app.post("/api/segmentation/jobs")
def create_segmentation_job(payload: Dict[str, Any], db: Session = Depends(get_db)) -> Dict[str, Any]:
    model_id = str(payload.get("modelId", "he-deconv-otsu"))
    if model_id != "he-deconv-otsu":
        matched = next((m for m in model_registry.list_models() if m["id"] == model_id), None)
        if not matched or not matched["available"]:
            raise HTTPException(
                status_code=503,
                detail=f"PyTorch checkpoint for '{model_id}' is not mounted. Set HBX_HOVERNET_WEIGHTS / HBX_HOVERNEXT_WEIGHTS or select 'he-deconv-otsu'.",
            )
    job_id = f"job-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    slide_id = payload.get("slideId")
    slide_ref = db.get(SlideRecord, slide_id) if isinstance(slide_id, str) else None
    rec = JobRecord(
        job_id=job_id,
        type="segmentation",
        slide_id=slide_ref.id if slide_ref else None,
        status="queued",
        stage=f"Queued for background worker ({model_id})",
        progress_pct=0.0,
        started_at=utc_now_dt(),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec.to_api_dict()


@app.websocket("/ws/tiles/{job_id}")
async def ws_tile_stream(websocket: WebSocket, job_id: str) -> None:
    await TILE_STREAM_HUB.connect(job_id, websocket)
    try:
        await websocket.send_json(
            {
                "event": "connected",
                "jobId": job_id,
                "stage": f"Connected to FastAPI WebSocket stream ({job_id})",
                "source": "fastapi_ws",
                "timestamp": utc_now_iso(),
            }
        )
        while True:
            msg = await websocket.receive_text()
            if "ping" in msg:
                await websocket.send_json({"event": "heartbeat", "jobId": job_id, "source": "fastapi_ws", "timestamp": utc_now_iso()})
    except WebSocketDisconnect:
        TILE_STREAM_HUB.disconnect(job_id, websocket)


# --- Reconciliation & Jobs ---


@app.post("/api/reconciliation/jobs")
def create_reconciliation_job(payload: Dict[str, Any], db: Session = Depends(get_db)) -> Dict[str, Any]:
    job_id = f"job-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    slide_id = payload.get("slideId")
    slide_ref = db.get(SlideRecord, slide_id) if isinstance(slide_id, str) else None
    rec = JobRecord(
        job_id=job_id,
        type="reconciliation",
        slide_id=slide_ref.id if slide_ref else None,
        status="queued",
        stage="Queued — attach research/tile_matching engine worker",
        progress_pct=0.0,
        started_at=utc_now_dt(),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec.to_api_dict()


@app.post("/api/reconciliation/run-sync")
def run_reconciliation_sync(body: SyncReconciliationPayload, db: Session = Depends(get_db)) -> Dict[str, Any]:
    if not RESEARCH_ENGINE_AVAILABLE:
        raise HTTPException(status_code=503, detail="Python research.tile_matching.reconciler unavailable.")

    local_instances = [
        LocalInstance(
            local_instance_id=item.local_instance_id,
            tile_id=item.tile_id,
            tile_row=item.tile_row,
            tile_col=item.tile_col,
            centroid=(float(item.centroid[0]), float(item.centroid[1])),
            bbox=(float(item.bbox[0]), float(item.bbox[1]), float(item.bbox[2]), float(item.bbox[3])),
            area_px=float(item.area_px),
            perimeter_px=float(item.perimeter_px),
            circularity=float(item.circularity),
            touches_tile_border=bool(item.touches_tile_border),
            appearance_mean_rgb=(
                (float(item.appearance_mean_rgb[0]), float(item.appearance_mean_rgb[1]), float(item.appearance_mean_rgb[2]))
                if item.appearance_mean_rgb and len(item.appearance_mean_rgb) == 3
                else None
            ),
        )
        for item in body.instances
    ]

    cfg_raw = body.config or {}
    cfg = ReconciliationConfig(
        strategy=cfg_raw.get("strategy", "constrained_bipartite"),
        min_score_accept=float(cfg_raw.get("minScoreAccept", cfg_raw.get("min_score_accept", 0.68))),
        min_score_review=float(cfg_raw.get("minScoreReview", cfg_raw.get("min_score_review", 0.40))),
        max_centroid_dist_px=float(cfg_raw.get("maxCentroidDistPx", cfg_raw.get("max_centroid_dist_px", 32.0))),
        min_boundary_compat=float(cfg_raw.get("minBoundaryCompat", cfg_raw.get("min_boundary_compat", 0.45))),
        prevent_adjacent_merge=bool(cfg_raw.get("preventAdjacentMerge", cfg_raw.get("prevent_adjacent_merge", True))),
    )

    result = reconcile_instances(local_instances, cfg)
    candidates_dict = [asdict(c) for c in result["candidates"]]
    summary = {
        "strategy": result["strategy"],
        "totalRawInstances": result["total_raw_instances"],
        "totalGlobalInstances": result["total_global_instances"],
        "duplicatesRemoved": result["duplicates_removed"],
        "fragmentsReconciled": result["fragments_reconciled"],
        "rejectedPairs": result["rejected_pairs"],
        "ambiguousPairs": result["ambiguous_pairs"],
        "localToGlobal": result["local_to_global"],
        "candidates": candidates_dict,
    }

    if body.slideId and db.get(SlideRecord, body.slideId):
        db.add(
            ReconciliationArtifactRecord(
                reconciliation_id=f"rec-{uuid.uuid4().hex[:10]}",
                slide_id=body.slideId,
                strategy=cfg.strategy,
                config_json=cfg_raw,
                summary_json={k: v for k, v in summary.items() if k != "candidates"},
                candidates_json=candidates_dict,
            )
        )
        db.commit()

    return summary


@app.get("/api/jobs")
def list_jobs(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    rows = db.query(JobRecord).order_by(JobRecord.started_at.desc()).limit(50).all()
    return [r.to_api_dict() for r in rows]


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    row = db.get(JobRecord, job_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
    return row.to_api_dict()


@app.get("/api/jobs/{job_id}/tiles")
def get_job_tiles(job_id: str, db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    if not db.get(JobRecord, job_id):
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
    rows = (
        db.query(TileResultRecord)
        .filter(TileResultRecord.job_id == job_id)
        .order_by(TileResultRecord.id.asc())
        .all()
    )
    return [
        {
            "tileId": r.tile_id,
            "slideId": r.slide_id,
            "row": r.row_idx,
            "col": r.col_idx,
            "x": r.origin_x,
            "y": r.origin_y,
            "width": r.width,
            "height": r.height,
            "status": r.status,
            "nucleiCount": r.nuclei_count,
            "tissueRatio": r.tissue_ratio,
            "latencyMs": r.latency_ms,
            "instances": r.instances_json or [],
        }
        for r in rows
    ]


@app.get("/api/reconciliation/slides/{slide_id}")
def get_slide_reconciliations(slide_id: str, db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    rows = (
        db.query(ReconciliationArtifactRecord)
        .filter(ReconciliationArtifactRecord.slide_id == slide_id)
        .order_by(ReconciliationArtifactRecord.created_at.desc())
        .all()
    )
    return [
        {
            "reconciliationId": r.reconciliation_id,
            "slideId": r.slide_id,
            "strategy": r.strategy,
            "config": r.config_json or {},
            "summary": r.summary_json or {},
            "candidates": r.candidates_json or [],
            "createdAt": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    row = db.get(JobRecord, job_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
    row.status = "cancelled"
    row.ended_at = utc_now_dt()
    row.stage = "Cancelled by user"
    db.commit()
    db.refresh(row)
    return row.to_api_dict()


# --- Experiments ---


@app.get("/api/experiments")
def list_experiments(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    rows = db.query(ExperimentRecord).order_by(ExperimentRecord.created_at.desc()).all()
    return [r.to_api_dict() for r in rows]


@app.get("/api/experiments/{experiment_id}")
def get_experiment(experiment_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    rec = db.get(ExperimentRecord, experiment_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Experiment not found.")
    return rec.to_api_dict()


@app.post("/api/experiments")
def create_experiment(body: ExperimentCreatePayload, db: Session = Depends(get_db)) -> Dict[str, Any]:
    exp_id = f"exp-{uuid.uuid4().hex[:8]}"
    rec = ExperimentRecord(
        experiment_id=exp_id,
        name=body.name,
        description=body.description,
        status="queued",
        stage="Registered in SQLAlchemy database — awaiting evaluation worker",
        progress_pct=0.0,
        provenance_label="backend_measured",
        is_demo=False,
        config_json=body.config,
        metrics_json=None,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec.to_api_dict()


@app.post("/api/experiments/{experiment_id}/run")
def run_experiment(experiment_id: str, db: Session = Depends(get_db)) -> Dict[str, Any]:
    rec = db.get(ExperimentRecord, experiment_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Experiment not found.")
    raise HTTPException(
        status_code=503,
        detail="Labeled ground-truth evaluation worker requires mounted PyTorch weights and dataset split manifest.",
    )
