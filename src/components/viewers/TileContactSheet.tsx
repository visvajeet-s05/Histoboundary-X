import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Slide, Tile } from '../../types/research';

function TileThumbnail({
  img,
  slide,
  tile,
}: {
  img: HTMLImageElement | null;
  slide: Slide;
  tile: Tile;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0D1524';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (img) {
      const sx = (tile.x / (slide.metadata.widthPx ?? img.naturalWidth)) * img.naturalWidth;
      const sy = (tile.y / (slide.metadata.heightPx ?? img.naturalHeight)) * img.naturalHeight;
      const sw = (tile.width / (slide.metadata.widthPx ?? img.naturalWidth)) * img.naturalWidth;
      const sh = (tile.height / (slide.metadata.heightPx ?? img.naturalHeight)) * img.naturalHeight;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

      // Overlap margin inset guide
      if (tile.overlapPx > 0) {
        const ox = (tile.overlapPx / tile.width) * canvas.width;
        const oy = (tile.overlapPx / tile.height) * canvas.height;
        ctx.strokeStyle = 'rgba(20, 184, 166, 0.85)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(ox / 2, oy / 2, canvas.width - ox, canvas.height - oy);
        ctx.setLineDash([]);
      }
    } else {
      ctx.fillStyle = '#475569';
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Backend tile', canvas.width / 2, canvas.height / 2);
      ctx.textAlign = 'left';
    }
  }, [img, slide, tile]);

  return (
    <canvas
      ref={ref}
      width={220}
      height={140}
      className="h-[112px] w-full rounded border border-slate-200 bg-[#0D1524] dark:border-slate-700"
      aria-label={`Extracted tile preview ${tile.tileId}`}
    />
  );
}

export function TileContactSheet({ slide, tiles }: { slide: Slide; tiles: Tile[] }) {
  const [page, setPage] = useState(0);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const pageSize = 6;
  const pageCount = Math.max(1, Math.ceil(tiles.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);

  useEffect(() => {
    setPage(0);
  }, [slide.id, tiles.length]);

  useEffect(() => {
    if (!slide.imageUrl) {
      setImg(null);
      return;
    }
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.referrerPolicy = 'no-referrer';
    el.onload = () => setImg(el);
    el.onerror = () => setImg(null);
    el.src = slide.imageUrl;
  }, [slide.imageUrl]);

  const slice = tiles.slice(safePage * pageSize, (safePage + 1) * pageSize);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {slice.map((tile) => (
          <div key={tile.tileId} className="space-y-1.5">
            <TileThumbnail img={img} slide={slide} tile={tile} />
            <div className="flex items-baseline justify-between font-mono text-[11px] tabular-nums">
              <span className="font-semibold text-slate-900 dark:text-slate-100">{tile.tileId}</span>
              <span className="text-slate-500 dark:text-slate-400">
                ({tile.x}, {tile.y}) px
              </span>
            </div>
            <p className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
              {tile.width}×{tile.height} · overlap {tile.overlapPx}px
              {tile.tissueRatio !== null ? ` · tissue ${Math.round(tile.tissueRatio * 100)}%` : ''}
            </p>
          </div>
        ))}
      </div>

      {pageCount > 1 ? (
        <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
          <span className="font-mono tabular-nums">
            Page {safePage + 1} / {pageCount} ({tiles.length} tiles)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
