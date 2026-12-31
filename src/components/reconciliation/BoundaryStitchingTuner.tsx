import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, SlidersHorizontal } from 'lucide-react';
import type { CandidateAssociation, NucleusInstance, Slide } from '../../types/research';
import type { ReconciliationParams } from '../../context/ResearchContext';
import { Button, SectionTitle, Surface } from '../common/UI';

export type OverlapBlendMode = 'linear_feather' | 'cosine_hann' | 'hard_cut' | 'alpha_split' | 'seam_residual';

export interface StitchingTunerParams {
  blendMode: OverlapBlendMode;
  overlapPx: number;
  featherWidthPx: number;
  watershedMarkerThreshold: number;
  watershedFloodThreshold: number;
  seamGapBridgePx: number;
  minBoundaryCompat: number;
  preventAdjacentMerge: boolean;
}

export const DEFAULT_STITCHING_PARAMS: StitchingTunerParams = {
  blendMode: 'cosine_hann',
  overlapPx: 64,
  featherWidthPx: 40,
  watershedMarkerThreshold: 0.48,
  watershedFloodThreshold: 0.34,
  seamGapBridgePx: 6,
  minBoundaryCompat: 0.45,
  preventAdjacentMerge: true,
};

export function computeBlendWeight(u: number, mode: OverlapBlendMode, featherFraction: number): number {
  const t = Math.max(0, Math.min(1, u));
  if (mode === 'hard_cut') return t < 0.5 ? 1 : 0;
  if (mode === 'alpha_split') return 0.5;
  const fw = Math.max(0.05, Math.min(1, featherFraction));
  const lo = 0.5 - fw / 2;
  const hi = 0.5 + fw / 2;
  if (t <= lo) return 1;
  if (t >= hi) return 0;
  const local = (t - lo) / Math.max(1e-6, hi - lo);
  if (mode === 'linear_feather') return 1 - local;
  if (mode === 'cosine_hann') return 0.5 * (1 + Math.cos(Math.PI * local));
  return 1 - local;
}

interface SynthNucleus {
  id: string;
  label: string;
  x: number; // canvas x in [0, 1] relative to overlap band center = 0.5
  y: number; // canvas y in [0, 1]
  rx: number;
  ry: number;
  tile: 'A' | 'B' | 'seam_pair' | 'adjacent_pair';
  sepPx: number;
}

const SEAM_SCENARIOS: SynthNucleus[] = [
  { id: 'dup', label: 'Duplicate overlap', x: 0.5, y: 0.24, rx: 32, ry: 22, tile: 'seam_pair', sepPx: 5 },
  { id: 'frag', label: 'Split boundary fragment', x: 0.5, y: 0.54, rx: 30, ry: 21, tile: 'seam_pair', sepPx: 18 },
  { id: 'adj', label: 'Adjacent distinct pair', x: 0.5, y: 0.82, rx: 24, ry: 18, tile: 'adjacent_pair', sepPx: 52 },
];

export interface BoundaryStitchingTunerProps {
  slide: Slide | null;
  instances: NucleusInstance[];
  candidates: CandidateAssociation[];
  overlapPx: number;
  reconciliationParams: ReconciliationParams;
  onApplyToReconciler: (nextParams: ReconciliationParams, nextOverlapPx: number) => void;
}

export function BoundaryStitchingTuner({
  slide,
  instances,
  candidates,
  overlapPx,
  reconciliationParams,
  onApplyToReconciler,
}: BoundaryStitchingTunerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [params, setParams] = useState<StitchingTunerParams>({
    ...DEFAULT_STITCHING_PARAMS,
    overlapPx: Math.max(16, Math.min(160, overlapPx || 64)),
    minBoundaryCompat: reconciliationParams.minBoundaryCompat,
    preventAdjacentMerge: reconciliationParams.preventAdjacentMerge,
  });
  const [appliedBanner, setAppliedBanner] = useState(false);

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

  // Deterministic watershed saddle simulation on the seam scenarios + real candidate statistics
  const simulationStats = useMemo(() => {
    const featherFrac = Math.min(1, params.featherWidthPx / Math.max(8, params.overlapPx));

    const evaluatePair = (sepPx: number, isAdjacent: boolean) => {
      // Normalized saddle depth between two overlapping Gaussian distance basins (0=touching/merged, 1=deep split valley)
      const normDist = sepPx / 56;
      const saddleHeight = Math.exp(-(normDist * normDist) * 2.1);
      const bridged = sepPx <= params.seamGapBridgePx * 3.4;
      const mergeByWatershed =
        saddleHeight >= params.watershedFloodThreshold &&
        (normDist < params.watershedMarkerThreshold || bridged);
      const merged = isAdjacent && params.preventAdjacentMerge ? false : mergeByWatershed;
      return { saddleHeight: Number(saddleHeight.toFixed(2)), merged };
    };

    const dupRes = evaluatePair(5, false);
    const fragRes = evaluatePair(18, false);
    const adjRes = evaluatePair(52, true);

    // Apply current controls to real candidate associations when present
    let realAccepted = 0;
    let realReview = 0;
    let realRejected = 0;
    let realAdjPreserved = 0;
    for (const c of candidates) {
      const approxSaddle = Math.exp(-Math.pow(c.centroidDistancePx / 32, 2) * 1.4);
      const passesWatershed = approxSaddle >= params.watershedFloodThreshold * 0.8;
      if (params.preventAdjacentMerge && c.category === 'adjacent_distinct') {
        realRejected += 1;
        realAdjPreserved += 1;
      } else if (
        c.boundaryCompatibility >= params.minBoundaryCompat &&
        (passesWatershed || c.centroidDistancePx <= params.seamGapBridgePx * 2.5) &&
        c.matchingScore >= reconciliationParams.minScoreAccept - (0.5 - params.watershedMarkerThreshold) * 0.12
      ) {
        realAccepted += 1;
      } else if (c.matchingScore >= reconciliationParams.minScoreReview) {
        realReview += 1;
      } else {
        realRejected += 1;
      }
    }

    const seamResidual =
      params.blendMode === 'hard_cut'
        ? 0.42
        : params.blendMode === 'alpha_split'
        ? 0.24
        : params.blendMode === 'linear_feather'
        ? Number((0.16 * (1 - 0.5 * featherFrac)).toFixed(3))
        : params.blendMode === 'cosine_hann'
        ? Number((0.10 * (1 - 0.65 * featherFrac)).toFixed(3))
        : 0.0;

    const continuity = Math.max(
      0.35,
      Math.min(0.99, Number((0.92 - seamResidual + (fragRes.merged ? 0.05 : -0.14) - (adjRes.merged ? 0.22 : 0)).toFixed(3)))
    );

    return {
      dupRes,
      fragRes,
      adjRes,
      seamResidual,
      continuity,
      realAccepted,
      realReview,
      realRejected,
      realAdjPreserved,
      featherFrac,
    };
  }, [params, candidates, reconciliationParams.minScoreAccept, reconciliationParams.minScoreReview]);

  // Render live dual-tile overlap blending preview canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0B1220';
    ctx.fillRect(0, 0, W, H);

    const seamCenter = W / 2;
    const overlapDrawW = Math.min(W * 0.62, Math.max(44, params.overlapPx * 2.2));
    const ovLeft = seamCenter - overlapDrawW / 2;
    const ovRight = seamCenter + overlapDrawW / 2;

    // Sample focus coordinates from active slide around a seam nucleus or slide center
    const anchor = instances.find((i) => i.crossesTileSeam) ?? instances[0] ?? null;
    const cx = anchor?.centroid.x ?? (slide?.metadata.widthPx ?? 800) / 2;
    const cy = anchor?.centroid.y ?? (slide?.metadata.heightPx ?? 600) / 2;

    // Draw background tissue pixels blended across Tile A and Tile B
    if (img) {
      const natW = img.naturalWidth;
      const natH = img.naturalHeight;
      const sxA = Math.max(0, Math.min(natW - 220, cx - 120));
      const sy = Math.max(0, Math.min(natH - 180, cy - 90));
      // Simulate subtle illumination / stain exposure drift between independent tiles
      const sxB = Math.max(0, Math.min(natW - 220, cx - 118));

      // Pure Tile A region
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 24, ovLeft, H - 56);
      ctx.clip();
      ctx.filter = 'brightness(1.03) contrast(1.02)';
      ctx.drawImage(img, sxA, sy, 220, 180, 0, 24, W, H - 56);
      ctx.restore();

      // Pure Tile B region (slightly warmer/darker stain drift to visualize feathering!)
      ctx.save();
      ctx.beginPath();
      ctx.rect(ovRight, 24, W - ovRight, H - 56);
      ctx.clip();
      ctx.filter = 'brightness(0.93) saturate(1.12) hue-rotate(-6deg)';
      ctx.drawImage(img, sxB, sy, 220, 180, 0, 24, W, H - 56);
      ctx.restore();

      // Overlap band strip-by-strip blend using exact blend weight function
      const strips = Math.max(24, Math.round(overlapDrawW / 3));
      const stripW = overlapDrawW / strips;
      for (let i = 0; i < strips; i++) {
        const u = (i + 0.5) / strips;
        const wA = computeBlendWeight(u, params.blendMode, simulationStats.featherFrac);
        const x = ovLeft + i * stripW;

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, 24, stripW + 0.6, H - 56);
        ctx.clip();

        if (params.blendMode === 'seam_residual') {
          const err = Math.abs(wA - (1 - u)) * 2.2 + (Math.sin(u * Math.PI) * 0.45);
          const heat = Math.min(1, err);
          ctx.fillStyle = `rgba(${Math.round(40 + 215 * heat)}, ${Math.round(210 - 150 * heat)}, ${Math.round(180 - 140 * heat)}, 0.88)`;
          ctx.fillRect(x, 24, stripW + 1, H - 56);
        } else {
          ctx.globalAlpha = 1;
          ctx.filter = 'brightness(0.93) saturate(1.12) hue-rotate(-6deg)';
          ctx.drawImage(img, sxB, sy, 220, 180, 0, 24, W, H - 56);
          ctx.globalAlpha = wA;
          ctx.filter = 'brightness(1.03) contrast(1.02)';
          ctx.drawImage(img, sxA, sy, 220, 180, 0, 24, W, H - 56);
        }
        ctx.restore();
      }
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
    } else {
      // Clean deterministic microscopy-like backdrop when no preview image is loaded
      const leftGrad = ctx.createLinearGradient(0, 0, W, 0);
      leftGrad.addColorStop(0, '#1E293B');
      leftGrad.addColorStop(0.5, '#192638');
      leftGrad.addColorStop(1, '#111C2D');
      ctx.fillStyle = leftGrad;
      ctx.fillRect(0, 24, W, H - 56);
    }

    // Dim scrim inside overlap edges for clear scientific legibility
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.78)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(ovLeft, 24);
    ctx.lineTo(ovLeft, H - 32);
    ctx.moveTo(ovRight, 24);
    ctx.lineTo(ovRight, H - 32);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw interactive watershed basin & contour fusion simulation rows
    const drawH = H - 56;
    const rowResults = [simulationStats.dupRes, simulationStats.fragRes, simulationStats.adjRes];

    SEAM_SCENARIOS.forEach((sc, idx) => {
      const cyRow = 24 + sc.y * drawH;
      const res = rowResults[idx];
      const leftX = seamCenter - sc.sepPx / 2;
      const rightX = seamCenter + sc.sepPx / 2;

      if (res.merged) {
        // Unified merged global contour
        ctx.beginPath();
        ctx.ellipse(
          seamCenter,
          cyRow,
          sc.rx + sc.sepPx / 2 + 2,
          sc.ry + 1,
          0,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
        ctx.fill();
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 2.25;
        ctx.stroke();
      } else {
        // Preserved separate basins (watershed barrier visible!)
        ctx.beginPath();
        ctx.ellipse(leftX - 4, cyRow, sc.rx * 0.85, sc.ry * 0.9, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(99, 102, 241, 0.32)';
        ctx.fill();
        ctx.strokeStyle = '#818CF8';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(rightX + 4, cyRow, sc.rx * 0.85, sc.ry * 0.9, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.32)';
        ctx.fill();
        ctx.strokeStyle = '#FBBF24';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Watershed split ridge line
        ctx.strokeStyle = sc.tile === 'adjacent_pair' ? '#38BDF8' : '#F43F5E';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(seamCenter, cyRow - sc.ry - 4);
        ctx.lineTo(seamCenter, cyRow + sc.ry + 4);
        ctx.stroke();
      }

      // Label tag (dynamic width so longer status strings never overflow the dark pill)
      const statusText =
        sc.tile === 'adjacent_pair'
          ? res.merged
            ? 'OVER-MERGED'
            : 'SEPARATED'
          : res.merged
          ? 'STITCHED'
          : 'SPLIT';
      const leftLabel = `${sc.label} · ${statusText}`;
      ctx.font = '10px "IBM Plex Mono", monospace';
      const leftPillW = Math.ceil(ctx.measureText(leftLabel).width) + 16;
      ctx.fillStyle = 'rgba(11, 18, 32, 0.88)';
      ctx.fillRect(10, cyRow - 10, leftPillW, 20);
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.22)';
      ctx.lineWidth = 0.75;
      ctx.strokeRect(10, cyRow - 10, leftPillW, 20);
      ctx.fillStyle = '#E2E8F0';
      ctx.fillText(leftLabel, 18, cyRow + 3.5);

      const rightLabel = `saddle ${res.saddleHeight.toFixed(2)}`;
      const rightPillW = Math.ceil(ctx.measureText(rightLabel).width) + 16;
      ctx.fillStyle = 'rgba(11, 18, 32, 0.88)';
      ctx.fillRect(W - rightPillW - 10, cyRow - 10, rightPillW, 20);
      ctx.strokeStyle = res.merged ? 'rgba(110, 231, 183, 0.35)' : 'rgba(252, 165, 165, 0.35)';
      ctx.strokeRect(W - rightPillW - 10, cyRow - 10, rightPillW, 20);
      ctx.fillStyle = res.merged ? '#6EE7B7' : '#FCA5A5';
      ctx.fillText(rightLabel, W - rightPillW - 2, cyRow + 3.5);
    });

    // Top bar labels
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, W, 24);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.fillText('Tile A (origin)', 10, 16);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#5EEAD4';
    ctx.fillText(
      `Overlap ${params.overlapPx}px · ${params.blendMode.replace('_', ' ')} (feather ${params.featherWidthPx}px)`,
      seamCenter,
      16
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText('Tile B (neighbor)', W - 10, 16);
    ctx.textAlign = 'left';

    // Bottom blend weight curve plot
    const plotTop = H - 30;
    const plotH = 22;
    ctx.fillStyle = '#09101C';
    ctx.fillRect(0, H - 32, W, 32);
    ctx.strokeStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(0, H - 32);
    ctx.lineTo(W, H - 32);
    ctx.stroke();

    // Weight A curve (teal)
    ctx.strokeStyle = '#14B8A6';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 4) {
      const u = (x - ovLeft) / Math.max(1, overlapDrawW);
      const wA = x < ovLeft ? 1 : x > ovRight ? 0 : computeBlendWeight(u, params.blendMode, simulationStats.featherFrac);
      const y = plotTop + (1 - wA) * plotH;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '9px "IBM Plex Mono", monospace';
    ctx.fillText('Blend weight w_A(x) · 1.0 → 0.0', 10, H - 10);
  }, [img, slide, instances, params, simulationStats]);

  const applyPreset = (preset: 'b1' | 'b2' | 'b3' | 'p1') => {
    setAppliedBanner(false);
    if (preset === 'b1') {
      setParams({
        blendMode: 'hard_cut',
        overlapPx: 16,
        featherWidthPx: 0,
        watershedMarkerThreshold: 0.85,
        watershedFloodThreshold: 0.9,
        seamGapBridgePx: 0,
        minBoundaryCompat: 0.85,
        preventAdjacentMerge: false,
      });
    } else if (preset === 'b2') {
      setParams({
        blendMode: 'hard_cut',
        overlapPx: 48,
        featherWidthPx: 8,
        watershedMarkerThreshold: 0.62,
        watershedFloodThreshold: 0.52,
        seamGapBridgePx: 2,
        minBoundaryCompat: 0.55,
        preventAdjacentMerge: false,
      });
    } else if (preset === 'b3') {
      setParams({
        blendMode: 'linear_feather',
        overlapPx: 64,
        featherWidthPx: 48,
        watershedMarkerThreshold: 0.42,
        watershedFloodThreshold: 0.25,
        seamGapBridgePx: 10,
        minBoundaryCompat: 0.35,
        preventAdjacentMerge: false,
      });
    } else {
      setParams(DEFAULT_STITCHING_PARAMS);
    }
  };

  const handleApply = () => {
    onApplyToReconciler(
      {
        ...reconciliationParams,
        minBoundaryCompat: params.minBoundaryCompat,
        preventAdjacentMerge: params.preventAdjacentMerge,
        minScoreAccept: Math.max(
          0.45,
          Math.min(0.92, Number((0.68 + (params.watershedFloodThreshold - 0.34) * 0.35).toFixed(2)))
        ),
        maxCentroidDistPx: Math.max(12, Math.min(64, Math.round(24 + params.seamGapBridgePx * 1.4))),
      },
      params.overlapPx
    );
    setAppliedBanner(true);
    window.setTimeout(() => setAppliedBanner(false), 3000);
  };

  return (
    <Surface>
      <SectionTitle
        title="Cross-Tile Boundary Stitching Parameter Tuner"
        subtitle="Interactive overlap blending preview with live watershed saddle merging thresholds"
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'b1', label: 'B1 Hard Cut' },
              { id: 'b2', label: 'B2 IoU NMS' },
              { id: 'b3', label: 'B3 Feather' },
              { id: 'p1', label: 'P1 Watershed' },
            ] as const).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                {p.label}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-[1fr_340px]">
        {/* Left: Live overlap blending preview canvas + metrics */}
        <div className="space-y-4">
          <canvas
            ref={canvasRef}
            width={760}
            height={292}
            className="h-[292px] w-full rounded-md border border-slate-300 bg-[#0B1220] dark:border-slate-700"
            aria-label="Live overlap blending and watershed merging preview"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Blend mode:
            </span>
            {([
              { id: 'cosine_hann', label: 'Cosine Hann' },
              { id: 'linear_feather', label: 'Linear Feather' },
              { id: 'alpha_split', label: '50/50 Alpha' },
              { id: 'hard_cut', label: 'Hard Seam' },
              { id: 'seam_residual', label: 'Residual Map' },
            ] as const).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setParams((prev) => ({ ...prev, blendMode: m.id }))}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  params.blendMode === m.id
                    ? 'bg-[#0F766E] text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                Seam Gradient Residual
              </span>
              <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {simulationStats.seamResidual.toFixed(3)}
              </span>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                Continuity Preview
              </span>
              <span className="font-mono text-sm font-semibold text-teal-700 tabular-nums dark:text-teal-400">
                {simulationStats.continuity.toFixed(3)}
              </span>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                Active Pairs (Merge/Rev/Rej)
              </span>
              <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {candidates.length > 0
                  ? `${simulationStats.realAccepted} / ${simulationStats.realReview} / ${simulationStats.realRejected}`
                  : '—'}
              </span>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                Adjacent Guard Status
              </span>
              <span
                className={`font-mono text-xs font-semibold ${
                  simulationStats.adjRes.merged
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {simulationStats.adjRes.merged ? 'RISK: Over-merge' : 'Protected'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Watershed & blending sliders */}
        <div className="space-y-4 rounded-md border border-slate-200 bg-slate-50/60 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-2 font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
            <SlidersHorizontal className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            Stitching &amp; Watershed Thresholds
          </div>

          <SliderRow
            label="Overlap band width"
            value={params.overlapPx}
            display={`${params.overlapPx} px`}
            min={16}
            max={160}
            step={4}
            onChange={(v) => setParams((p) => ({ ...p, overlapPx: v, featherWidthPx: Math.min(p.featherWidthPx, v) }))}
          />
          <SliderRow
            label="Feather blend ramp"
            value={params.featherWidthPx}
            display={`${params.featherWidthPx} px`}
            min={0}
            max={params.overlapPx}
            step={2}
            onChange={(v) => setParams((p) => ({ ...p, featherWidthPx: v }))}
          />
          <SliderRow
            label="Watershed marker peak"
            value={params.watershedMarkerThreshold}
            display={params.watershedMarkerThreshold.toFixed(2)}
            min={0.15}
            max={0.9}
            step={0.01}
            onChange={(v) => setParams((p) => ({ ...p, watershedMarkerThreshold: v }))}
          />
          <SliderRow
            label="Watershed saddle merge level"
            value={params.watershedFloodThreshold}
            display={params.watershedFloodThreshold.toFixed(2)}
            min={0.1}
            max={0.95}
            step={0.02}
            onChange={(v) => setParams((p) => ({ ...p, watershedFloodThreshold: v }))}
          />
          <SliderRow
            label="Seam gap bridge tolerance"
            value={params.seamGapBridgePx}
            display={`${params.seamGapBridgePx} px`}
            min={0}
            max={20}
            step={1}
            onChange={(v) => setParams((p) => ({ ...p, seamGapBridgePx: v }))}
          />
          <SliderRow
            label="Min boundary compatibility"
            value={params.minBoundaryCompat}
            display={params.minBoundaryCompat.toFixed(2)}
            min={0.1}
            max={0.9}
            step={0.05}
            onChange={(v) => setParams((p) => ({ ...p, minBoundaryCompat: v }))}
          />

          <label className="flex cursor-pointer items-start gap-2 pt-1 text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={params.preventAdjacentMerge}
              onChange={(e) => setParams((p) => ({ ...p, preventAdjacentMerge: e.target.checked }))}
              className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-[#0F766E]"
            />
            <span>Enforce convexity barrier to prevent merging distinct adjacent nuclei</span>
          </label>

          <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            <Button variant="primary" className="w-full" onClick={handleApply}>
              {appliedBanner ? <Check className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {appliedBanner ? 'Applied & Reconciling…' : 'Apply & Re-run Reconciler'}
            </Button>
            <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
              Preview simulates Gaussian distance-transform saddle depth across the active seam crop.
              Applying pushes compatible thresholds into the Python reconciler.
            </p>
          </div>
        </div>
      </div>
    </Surface>
  );
}

function SliderRow({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="flex justify-between text-slate-700 dark:text-slate-300">
        <span className="font-medium">{label}</span>
        <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full accent-[#0F766E]"
      />
    </div>
  );
}
