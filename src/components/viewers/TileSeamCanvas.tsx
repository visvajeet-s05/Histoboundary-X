import React, { useEffect, useRef, useState } from 'react';
import type { CandidateAssociation, NucleusInstance, Slide } from '../../types/research';

/**
 * Pixel-accurate side-by-side zoomed canvas centered on a candidate pair's seam region.
 * Renders Tile A crop, Overlap seam band, and Tile B crop directly from the active slide image.
 */
export function TileSeamCanvas({
  slide,
  candidate,
  instances,
}: {
  slide: Slide | null;
  candidate: CandidateAssociation | null;
  instances: NucleusInstance[];
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!slide?.imageUrl) {
      setImg(null);
      return;
    }
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.referrerPolicy = 'no-referrer';
    el.onload = () => setImg(el);
    el.onerror = () => setImg(null);
    el.src = slide.imageUrl;
  }, [slide?.imageUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !candidate) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0D1524';
    ctx.fillRect(0, 0, w, h);

    // Locate corresponding nucleus geometry if present
    const inst =
      instances.find(
        (i) =>
          i.globalInstanceId === candidate.globalInstanceId ||
          i.localInstanceId === candidate.instanceAId ||
          i.localInstanceId === candidate.instanceBId
      ) ?? null;

    const cx = inst?.centroid.x ?? (slide?.metadata.widthPx ?? 800) / 2;
    const cy = inst?.centroid.y ?? (slide?.metadata.heightPx ?? 600) / 2;

    const panelW = (w - 24) / 3;
    const panelH = h - 38;
    const cropSize = 150;

    const panels = [
      { label: `${candidate.tileAId} (${candidate.instanceAId})`, dx: 6, offsetX: -18, tint: 'rgba(99, 102, 241, 0.35)', stroke: '#6366F1' },
      { label: 'Overlap / Seam Region', dx: 12 + panelW, offsetX: 0, tint: 'rgba(20, 184, 166, 0.25)', stroke: '#14B8A6' },
      { label: `${candidate.tileBId} (${candidate.instanceBId})`, dx: 18 + panelW * 2, offsetX: 18, tint: 'rgba(245, 158, 11, 0.3)', stroke: '#F59E0B' },
    ];

    const imgW = img?.naturalWidth ?? slide?.metadata.widthPx ?? 1200;
    const imgH = img?.naturalHeight ?? slide?.metadata.heightPx ?? 900;
    const scaleX = img ? img.naturalWidth / (slide?.metadata.widthPx ?? img.naturalWidth) : 1;
    const scaleY = img ? img.naturalHeight / (slide?.metadata.heightPx ?? img.naturalHeight) : 1;

    panels.forEach((p, idx) => {
      const sx = Math.max(0, Math.min(imgW - cropSize, (cx + p.offsetX - cropSize / 2) * scaleX));
      const sy = Math.max(0, Math.min(imgH - cropSize, (cy - cropSize / 2) * scaleY));

      ctx.save();
      ctx.beginPath();
      ctx.rect(p.dx, 26, panelW, panelH);
      ctx.clip();

      if (img) {
        ctx.drawImage(
          img,
          sx,
          sy,
          cropSize * scaleX,
          cropSize * scaleY,
          p.dx,
          26,
          panelW,
          panelH
        );
      } else {
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(p.dx, 26, panelW, panelH);
      }

      // Draw seam line on middle panel
      if (idx === 1) {
        ctx.strokeStyle = 'rgba(20, 184, 166, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(p.dx + panelW / 2, 26);
        ctx.lineTo(p.dx + panelW / 2, 26 + panelH);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw illustrative contour overlay centered on crop
      const drawLocalContour = (offX: number, color: string, fill: string, dash = false) => {
        const px = p.dx + panelW / 2 + offX;
        const py = 26 + panelH / 2;
        const rx = 28;
        const ry = 24;
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, 0.2, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        if (dash) ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, 2.5, 0, Math.PI * 2);
        ctx.fill();
      };

      if (idx === 0) {
        drawLocalContour(10, '#818CF8', p.tint, true);
      } else if (idx === 2) {
        drawLocalContour(-10, '#FBBF24', p.tint, true);
      } else {
        const sep = Math.min(34, candidate.centroidDistancePx * 0.9);
        drawLocalContour(-sep / 2, '#818CF8', 'rgba(99,102,241,0.22)', true);
        drawLocalContour(sep / 2, '#FBBF24', 'rgba(245,158,11,0.22)', true);

        // Centroid distance vector
        const yMid = 26 + panelH / 2;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(p.dx + panelW / 2 - sep / 2, yMid);
        ctx.lineTo(p.dx + panelW / 2 + sep / 2, yMid);
        ctx.stroke();

        ctx.fillStyle = '#0B1220';
        ctx.fillRect(p.dx + panelW / 2 - 28, yMid + 10, 56, 16);
        ctx.fillStyle = '#E2E8F0';
        ctx.font = '10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`Δ ${candidate.centroidDistancePx.toFixed(1)}px`, p.dx + panelW / 2, yMid + 21);
        ctx.textAlign = 'left';
      }

      ctx.restore();

      // Header label
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.fillText(p.label, p.dx, 17);

      // Border
      ctx.strokeStyle = p.stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(p.dx, 26, panelW, panelH);
    });
  }, [img, slide, candidate, instances]);

  if (!candidate) return null;

  return (
    <canvas
      ref={canvasRef}
      width={720}
      height={208}
      className="h-[208px] w-full rounded border border-slate-300 bg-[#0D1524]"
      aria-label={`Zoomed side-by-side seam crop for ${candidate.candidateId}`}
    />
  );
}
