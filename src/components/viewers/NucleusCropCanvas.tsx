import React, { useEffect, useRef, useState } from 'react';
import type { NucleusInstance, Slide } from '../../types/research';

/**
 * Renders a crisp zoomed 1:1 / high-magnification H&E microscopy crop centered on
 * a selected nucleus with raw and refined contour overlays and a physical scale bar.
 */
export function NucleusCropCanvas({
  slide,
  instance,
  cropSizePx = 110,
}: {
  slide: Slide;
  instance: NucleusInstance;
  cropSizePx?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0D1524';
    ctx.fillRect(0, 0, w, h);

    const cx = instance.centroid.x;
    const cy = instance.centroid.y;
    const cropH = (cropSizePx * h) / w;
    const sx = cx - cropSizePx / 2;
    const sy = cy - cropH / 2;
    const scale = w / cropSizePx;

    if (img) {
      const natW = img.naturalWidth || slide.metadata.widthPx || 1;
      const natH = img.naturalHeight || slide.metadata.heightPx || 1;
      const slideW = slide.metadata.widthPx ?? natW;
      const slideH = slide.metadata.heightPx ?? natH;
      const rx = natW / slideW;
      const ry = natH / slideH;
      ctx.drawImage(img, sx * rx, sy * ry, cropSizePx * rx, cropH * ry, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('No pixel preview', w / 2, h / 2);
      ctx.textAlign = 'left';
    }

    const drawPoly = (pts: { x: number; y: number }[], stroke: string, dash: number[], width: number) => {
      if (pts.length < 3) return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo((pts[0].x - sx) * scale, (pts[0].y - sy) * scale);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo((pts[i].x - sx) * scale, (pts[i].y - sy) * scale);
      }
      ctx.closePath();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.stroke();
      ctx.restore();
    };

    // Raw dashed indigo contour
    drawPoly(instance.rawContour, 'rgba(129, 140, 248, 0.95)', [4, 3], 1.5);
    // Refined solid contour colored by reliability state
    if (instance.refinedContour) {
      const col =
        instance.reliabilityState === 'reliable'
          ? '#10B981'
          : instance.reliabilityState === 'uncertain'
          ? '#F59E0B'
          : '#EF4444';
      drawPoly(instance.refinedContour, col, [], 2);
    }

    // Center crosshair
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 6, h / 2);
    ctx.lineTo(w / 2 + 6, h / 2);
    ctx.moveTo(w / 2, h / 2 - 6);
    ctx.lineTo(w / 2, h / 2 + 6);
    ctx.stroke();

    // Scale bar bottom-right
    const mpp = slide.metadata.micronsPerPixelX;
    if (mpp) {
      const barPx = 48;
      const um = Math.round((barPx / scale) * mpp);
      ctx.fillStyle = 'rgba(11,18,32,0.8)';
      ctx.fillRect(w - 64, h - 24, 58, 18);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(`${um} µm`, w - 58, h - 12);
      ctx.fillRect(w - 58, h - 8, 46, 2);
    }
  }, [img, instance, slide, cropSizePx]);

  return (
    <div className="overflow-hidden rounded border border-slate-200 bg-[#0D1524] dark:border-slate-700">
      <canvas
        ref={canvasRef}
        width={280}
        height={176}
        className="block h-[144px] w-full object-cover"
        aria-label={`Zoomed microscopy crop for ${instance.globalInstanceId ?? instance.localInstanceId}`}
      />
      <div className="flex items-center justify-between bg-slate-900 px-2.5 py-1 font-mono text-[10px] text-slate-300 tabular-nums">
        <span>({Math.round(instance.centroid.x)}, {Math.round(instance.centroid.y)}) px</span>
        <span>Dashed raw · Solid refined</span>
      </div>
    </div>
  );
}
