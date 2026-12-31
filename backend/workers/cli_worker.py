"""Standalone polling database worker for queued HistoBoundary-X segmentation jobs.

Run: python -m backend.workers.cli_worker
"""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image
import numpy as np

from backend.database import JobRecord, SlideRecord, TileResultRecord, db_manager
from backend.workers.inference_worker import segment_tile_he_deconv

logging.basicConfig(level=logging.INFO, format="%(asctime)s [worker] %(levelname)s %(message)s")
logger = logging.getLogger("hbx.worker")


def process_queued_job(job_id: str) -> None:
    assert db_manager.SessionLocal is not None
    with db_manager.SessionLocal() as db:
        job = db.get(JobRecord, job_id)
        if not job or job.status != "queued":
            return
        slide = db.get(SlideRecord, job.slide_id) if job.slide_id else None
        if not slide or not slide.storage_path or not Path(slide.storage_path).is_file():
            job.status = "failed"
            job.error_message = "Source slide file missing on worker storage volume."
            job.ended_at = datetime.now(timezone.utc)
            db.commit()
            return

        job.status = "running"
        job.stage = f"Worker processing {slide.display_name}"
        db.commit()

        try:
            with Image.open(slide.storage_path) as img:
                rgb = np.array(img.convert("RGB"))
            h, w, _ = rgb.shape
            tile_size = 384
            overlap = 64
            stride = tile_size - overlap
            coords = [
                (r, c, x, y)
                for r, y in enumerate(range(0, h, stride))
                for c, x in enumerate(range(0, w, stride))
            ]
            total = len(coords)
            job.total_units = total
            db.commit()

            batch = []
            for idx, (r, c, x, y) in enumerate(coords, start=1):
                crop = rgb[y : min(h, y + tile_size), x : min(w, x + tile_size)]
                tid = f"T{r:02d}_{c:02d}"
                res = segment_tile_he_deconv(crop, tid, x, y)
                batch.append(
                    TileResultRecord(
                        job_id=job.job_id,
                        slide_id=slide.id,
                        tile_id=tid,
                        row_idx=r,
                        col_idx=c,
                        origin_x=x,
                        origin_y=y,
                        width=int(crop.shape[1]),
                        height=int(crop.shape[0]),
                        status=res["status"],
                        nuclei_count=res["nucleiCount"],
                        latency_ms=res["latencyMs"],
                        tissue_ratio=res["tissueRatio"],
                        instances_json=res["instances"],
                    )
                )
                if len(batch) >= 16 or idx == total:
                    db.add_all(batch)
                    batch.clear()
                    job.completed_units = idx
                    job.progress_pct = round((idx / max(1, total)) * 100.0, 1)
                    job.stage = f"Processed {tid} ({idx}/{total})"
                    db.commit()

            job.status = "completed"
            job.progress_pct = 100.0
            job.ended_at = datetime.now(timezone.utc)
            job.stage = f"Completed {total} tiles on background worker"
            db.commit()
            logger.info("Completed job %s (%d tiles)", job.job_id, total)
        except Exception as exc:
            job.status = "failed"
            job.error_message = str(exc)
            job.ended_at = datetime.now(timezone.utc)
            db.commit()
            logger.exception("Job %s failed", job.job_id)


def main() -> None:
    db_manager.initialize()
    logger.info("Worker online (dialect=%s). Polling jobs table every 2s.", db_manager.dialect)
    while True:
        try:
            assert db_manager.SessionLocal is not None
            with db_manager.SessionLocal() as db:
                pending = (
                    db.query(JobRecord.job_id)
                    .filter(JobRecord.status == "queued", JobRecord.type == "segmentation")
                    .limit(5)
                    .all()
                )
                ids = [row[0] for row in pending]
            for jid in ids:
                process_queued_job(jid)
        except Exception as exc:
            logger.warning("Worker poll error: %s", exc)
        time.sleep(2.0)


if __name__ == "__main__":
    main()
