import type {
  BoundaryRecord,
  CandidateAssociation,
  LocalDetectionInstance,
  NucleusInstance,
  Point2D,
  ReconciliationResult,
  ReliabilityState,
  Slide,
  SlideAnalysisArtifacts,
  StainChannel,
  ThresholdSweepRow,
  Tile,
  UncertaintySummary,
} from '../types/research';
import type { ReconciliationParams } from '../context/ResearchContext';

// Normalized Ruifrok & Johnston H&E stain absorption vectors
const H_VEC = [0.6500286, 0.704031, 0.2860126];
const E_VEC = [0.072133, 0.990184, 0.105096];

function cross(a: number[], b: number[]): number[] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normVec(v: number[]): number[] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function invert3x3(m: number[][]): number[][] {
  const [
    [a, b, c],
    [d, e, f],
    [g, h, i],
  ] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C || 1;
  return [
    [A / det, D / det, G / det],
    [B / det, E / det, H / det],
    [C / det, F / det, I / det],
  ];
}

const R_VEC = normVec(cross(H_VEC, E_VEC));
const STAIN_MATRIX = [
  normVec(H_VEC),
  normVec(E_VEC),
  R_VEC,
];
const INV_STAIN = invert3x3(STAIN_MATRIX);

function toOpticalDensity(r: number, g: number, b: number): [number, number, number] {
  return [
    -Math.log10((Math.max(1, r) + 0.5) / 256),
    -Math.log10((Math.max(1, g) + 0.5) / 256),
    -Math.log10((Math.max(1, b) + 0.5) / 256),
  ];
}

export function extractStainOD(r: number, g: number, b: number): { h: number; e: number; res: number; total: number } {
  const [odR, odG, odB] = toOpticalDensity(r, g, b);
  const h = odR * INV_STAIN[0][0] + odG * INV_STAIN[1][0] + odB * INV_STAIN[2][0];
  const e = odR * INV_STAIN[0][1] + odG * INV_STAIN[1][1] + odB * INV_STAIN[2][1];
  const res = odR * INV_STAIN[0][2] + odG * INV_STAIN[1][2] + odB * INV_STAIN[2][2];
  return {
    h: Math.max(0, h),
    e: Math.max(0, e),
    res: Math.max(0, res),
    total: Math.max(0, odR + odG + odB),
  };
}

/**
 * Generates a real deconvolved Hematoxylin or Eosin optical-density image canvas
 * from an HTMLImageElement for live inspection in SlideCanvasViewer.
 */
export function buildStainChannelCanvas(
  img: HTMLImageElement,
  channel: StainChannel,
  maxDim = 1024
): HTMLCanvasElement | null {
  if (channel === 'he') return null;
  const natW = img.naturalWidth || 1;
  const natH = img.naturalHeight || 1;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const { h: hVal, e: eVal } = extractStainOD(r, g, b);
    if (channel === 'hematoxylin') {
      // Reconstruct pure Hematoxylin stain absorption on brightfield white
      const s = Math.min(1.4, hVal * 1.15);
      d[i] = Math.round(255 * Math.exp(-s * H_VEC[0] * 1.9));
      d[i + 1] = Math.round(255 * Math.exp(-s * H_VEC[1] * 1.9));
      d[i + 2] = Math.round(255 * Math.exp(-s * H_VEC[2] * 1.9));
    } else {
      // Reconstruct pure Eosin stain absorption
      const s = Math.min(1.4, eVal * 1.25);
      d[i] = Math.round(255 * Math.exp(-s * E_VEC[0] * 1.9));
      d[i + 1] = Math.round(255 * Math.exp(-s * E_VEC[1] * 1.9));
      d[i + 2] = Math.round(255 * Math.exp(-s * E_VEC[2] * 1.9));
    }
    d[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

/**
 * Generates a real dual-channel optical blend between pure Hematoxylin (0),
 * original H&E (50), and pure Eosin (100) for continuous microscope inspection.
 */
export function buildBlendedStainCanvas(
  img: HTMLImageElement,
  blendPct: number,
  maxDim = 960
): HTMLCanvasElement | null {
  const natW = img.naturalWidth || 1;
  const natH = img.naturalHeight || 1;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Weight Hematoxylin vs Eosin using slider 0..100 (50 = balanced H&E)
  const hWeight = Math.max(0, Math.min(2, (100 - blendPct) / 50));
  const eWeight = Math.max(0, Math.min(2, blendPct / 50));

  for (let i = 0; i < d.length; i += 4) {
    const { h: hVal, e: eVal } = extractStainOD(d[i], d[i + 1], d[i + 2]);
    const hS = Math.min(1.5, hVal * hWeight);
    const eS = Math.min(1.5, eVal * eWeight);
    d[i] = Math.round(255 * Math.exp(-(hS * H_VEC[0] + eS * E_VEC[0]) * 1.85));
    d[i + 1] = Math.round(255 * Math.exp(-(hS * H_VEC[1] + eS * E_VEC[1]) * 1.85));
    d[i + 2] = Math.round(255 * Math.exp(-(hS * H_VEC[2] + eS * E_VEC[2]) * 1.85));
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

/**
 * Computes real Reinhard-style mean/std OD normalization or Macenko percentile
 * stretch across tissue Hematoxylin optical density values.
 */
function normalizeHematoxylinOD(
  hemOD: Float32Array,
  tissueMask: Uint8Array,
  mode: 'none' | 'macenko' | 'reinhard'
): void {
  if (mode === 'none') return;
  const vals: number[] = [];
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let i = 0; i < hemOD.length; i++) {
    if (!tissueMask[i]) continue;
    const v = hemOD[i];
    sum += v;
    sumSq += v * v;
    n += 1;
    if (mode === 'macenko' && n % 4 === 0) vals.push(v);
  }
  if (n < 32) return;
  if (mode === 'reinhard') {
    const mean = sum / n;
    const std = Math.sqrt(Math.max(1e-5, sumSq / n - mean * mean));
    const targetMean = 0.42;
    const targetStd = 0.24;
    for (let i = 0; i < hemOD.length; i++) {
      if (!tissueMask[i]) continue;
      hemOD[i] = Math.max(0, ((hemOD[i] - mean) / std) * targetStd + targetMean);
    }
  } else {
    vals.sort((a, b) => a - b);
    const pLow = vals[Math.floor(vals.length * 0.02)] ?? 0.05;
    const pHigh = vals[Math.floor(vals.length * 0.99)] ?? 0.9;
    const span = Math.max(0.15, pHigh - pLow);
    for (let i = 0; i < hemOD.length; i++) {
      if (!tissueMask[i]) continue;
      hemOD[i] = Math.max(0, Math.min(1.8, ((hemOD[i] - pLow) / span) * 0.95));
    }
  }
}

/**
 * Splits a large touching-nuclei connected component using an exact 2-pass chamfer
 * distance map and local-maxima Voronoi/watershed partitioning.
 */
function splitTouchingComponent(
  pts: Array<{ x: number; y: number }>,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  minAreaWork: number
): Array<Array<{ x: number; y: number }>> {
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (bw < 6 || bh < 6 || pts.length < minAreaWork * 2.3 || bw * bh > 24000) {
    return [pts];
  }
  const occ = new Uint8Array(bw * bh);
  for (const p of pts) occ[(p.y - minY) * bw + (p.x - minX)] = 1;

  // Two-pass chamfer distance transform
  const dist = new Float32Array(bw * bh);
  for (let i = 0; i < occ.length; i++) dist[i] = occ[i] ? 9999 : 0;
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      const i = y * bw + x;
      if (!occ[i]) continue;
      dist[i] = Math.min(dist[i], dist[i - 1] + 1, dist[i - bw] + 1, dist[i - bw - 1] + 1.4, dist[i - bw + 1] + 1.4);
    }
  }
  for (let y = bh - 2; y >= 1; y--) {
    for (let x = bw - 2; x >= 1; x--) {
      const i = y * bw + x;
      if (!occ[i]) continue;
      dist[i] = Math.min(dist[i], dist[i + 1] + 1, dist[i + bw] + 1, dist[i + bw + 1] + 1.4, dist[i + bw - 1] + 1.4);
    }
  }

  // Find prominent interior peaks
  const candidates: Array<{ x: number; y: number; d: number }> = [];
  for (let y = 2; y < bh - 2; y++) {
    for (let x = 2; x < bw - 2; x++) {
      const i = y * bw + x;
      const d = dist[i];
      if (d < 2.6) continue;
      let isMax = true;
      for (let dy = -2; dy <= 2 && isMax; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (dist[(y + dy) * bw + (x + dx)] > d) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) candidates.push({ x, y, d });
    }
  }
  if (candidates.length < 2) return [pts];

  candidates.sort((a, b) => b.d - a.d);
  const seeds: Array<{ x: number; y: number }> = [];
  const minSeedDist = Math.max(4.5, Math.sqrt(minAreaWork) * 0.78);
  for (const c of candidates) {
    if (seeds.every((s) => Math.hypot(s.x - c.x, s.y - c.y) >= minSeedDist)) {
      seeds.push({ x: c.x, y: c.y });
      if (seeds.length >= 6) break;
    }
  }
  if (seeds.length < 2) return [pts];

  const groups: Array<Array<{ x: number; y: number }>> = seeds.map(() => []);
  for (const p of pts) {
    const lx = p.x - minX;
    const ly = p.y - minY;
    let bestIdx = 0;
    let bestD = Infinity;
    for (let s = 0; s < seeds.length; s++) {
      const d = (lx - seeds[s].x) ** 2 + (ly - seeds[s].y) ** 2;
      if (d < bestD) {
        bestD = d;
        bestIdx = s;
      }
    }
    groups[bestIdx].push(p);
  }
  const valid = groups.filter((g) => g.length >= Math.max(8, minAreaWork * 0.6));
  return valid.length >= 2 ? valid : [pts];
}

/**
 * Runs a real multi-threshold sensitivity sweep against the active slide image
 * so researchers can compare detection counts and nucleus sizes side by side.
 */
export async function runThresholdSweep(params: {
  slide: Slide;
  tileSize: number;
  overlapPx: number;
  centerThreshold: number;
  minNucleusAreaPx: number;
  stainNormalization?: 'none' | 'macenko' | 'reinhard';
}): Promise<ThresholdSweepRow[]> {
  if (!params.slide.imageUrl) return [];
  const img = await loadImageElement(params.slide.imageUrl);
  const natW = img.naturalWidth || params.slide.metadata.widthPx || 1000;
  const natH = img.naturalHeight || params.slide.metadata.heightPx || 800;
  const workScale = Math.min(1, 560 / Math.max(natW, natH));
  const workW = Math.max(64, Math.round(natW * workScale));
  const workH = Math.max(64, Math.round(natH * workScale));
  const canvas = document.createElement('canvas');
  canvas.width = workW;
  canvas.height = workH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, workW, workH);
  const rgba = ctx.getImageData(0, 0, workW, workH).data;

  const totalPixels = workW * workH;
  const hemOD = new Float32Array(totalPixels);
  const tissueMask = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    const od = extractStainOD(rgba[p], rgba[p + 1], rgba[p + 2]);
    hemOD[i] = od.h;
    const lum = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    if (lum < 228 && od.total > 0.12) tissueMask[i] = 1;
  }
  normalizeHematoxylinOD(hemOD, tissueMask, params.stainNormalization ?? 'none');
  const otsuBase = computeOtsuThreshold(hemOD, tissueMask);
  const minAreaWork = Math.max(8, Math.round(params.minNucleusAreaPx * workScale * workScale * 0.65));
  const maxAreaWork = Math.max(minAreaWork + 120, Math.round(workW * workH * 0.025));
  const invAreaScale = 1 / (workScale * workScale);

  const offsets = [
    { delta: -0.14, label: 'Sensitive (−0.14)' },
    { delta: 0, label: 'Current' },
    { delta: 0.14, label: 'Strict (+0.14)' },
  ];

  const rows: ThresholdSweepRow[] = [];
  for (const off of offsets) {
    const tUser = Math.max(0.15, Math.min(0.9, Number((params.centerThreshold + off.delta).toFixed(2))));
    const thr = Math.max(0.16, otsuBase * (0.72 + tUser * 0.56));
    const visited = new Uint8Array(totalPixels);
    let count = 0;
    let totalAreaPx = 0;
    const qx = new Int32Array(8000);
    const qy = new Int32Array(8000);

    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const idx = y * workW + x;
        if (visited[idx] || !tissueMask[idx] || hemOD[idx] < thr) continue;
        let qh = 0;
        let qt = 0;
        visited[idx] = 1;
        qx[qt] = x;
        qy[qt] = y;
        qt += 1;
        while (qh < qt) {
          const cx = qx[qh];
          const cy = qy[qh];
          qh += 1;
          const nbs = [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]];
          for (const [nx, ny] of nbs) {
            if (nx < 0 || nx >= workW || ny < 0 || ny >= workH) continue;
            const ni = ny * workW + nx;
            if (!visited[ni] && tissueMask[ni] && hemOD[ni] >= thr && qt < qx.length) {
              visited[ni] = 1;
              qx[qt] = nx;
              qy[qt] = ny;
              qt += 1;
            }
          }
        }
        if (qt >= minAreaWork && qt <= maxAreaWork) {
          count += 1;
          totalAreaPx += qt * invAreaScale;
        }
      }
    }
    const tiles = generateTileBoxes(params.slide.id, natW, natH, params.tileSize, params.overlapPx);
    let skippedTiles = 0;
    for (const tile of tiles) {
      const tx0 = Math.max(0, Math.floor(tile.x * workScale));
      const ty0 = Math.max(0, Math.floor(tile.y * workScale));
      const tx1 = Math.min(workW, Math.ceil((tile.x + tile.width) * workScale));
      const ty1 = Math.min(workH, Math.ceil((tile.y + tile.height) * workScale));
      let tTissue = 0;
      let tPx = 0;
      for (let y = ty0; y < ty1; y++) {
        for (let x = tx0; x < tx1; x++) {
          tPx += 1;
          if (tissueMask[y * workW + x]) tTissue += 1;
        }
      }
      if (tTissue / Math.max(1, tPx) < 0.05) skippedTiles += 1;
    }

    rows.push({
      threshold: tUser,
      label: off.label,
      rawCount: count,
      meanAreaPx: count > 0 ? Math.round(totalAreaPx / count) : 0,
      skippedTiles,
    });
  }
  return rows;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Unable to load slide image from ${url}`));
    img.src = url;
  });
}

function computeOtsuThreshold(values: Float32Array, mask: Uint8Array): number {
  const bins = 64;
  const hist = new Float64Array(bins);
  let maxVal = 0.001;
  let count = 0;

  for (let i = 0; i < values.length; i++) {
    if (mask[i] && values[i] > maxVal) maxVal = values[i];
  }
  const scale = (bins - 1) / maxVal;
  for (let i = 0; i < values.length; i++) {
    if (!mask[i]) continue;
    const b = Math.max(0, Math.min(bins - 1, Math.floor(values[i] * scale)));
    hist[b] += 1;
    count += 1;
  }
  if (count === 0) return 0.35;

  let totalSum = 0;
  for (let b = 0; b < bins; b++) totalSum += b * hist[b];

  let sumB = 0;
  let wB = 0;
  let maxBetween = -1;
  let bestBin = 24;

  for (let b = 0; b < bins; b++) {
    wB += hist[b];
    if (wB === 0) continue;
    const wF = count - wB;
    if (wF === 0) break;
    sumB += b * hist[b];
    const mB = sumB / wB;
    const mF = (totalSum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxBetween) {
      maxBetween = between;
      bestBin = b;
    }
  }
  return (bestBin / scale) * 1.05;
}

function buildRadialContour(
  borderPts: Array<{ x: number; y: number }>,
  cx: number,
  cy: number,
  scaleX: number,
  scaleY: number,
  sectors = 14
): Point2D[] {
  if (borderPts.length < 3) {
    return [
      { x: cx * scaleX - 3, y: cy * scaleY - 3 },
      { x: cx * scaleX + 3, y: cy * scaleY - 3 },
      { x: cx * scaleX + 3, y: cy * scaleY + 3 },
      { x: cx * scaleX - 3, y: cy * scaleY + 3 },
    ];
  }
  const bestDist = new Float32Array(sectors);
  const bestPt: Array<{ x: number; y: number } | null> = new Array(sectors).fill(null);

  for (const pt of borderPts) {
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const dist = Math.hypot(dx, dy);
    let ang = Math.atan2(dy, dx);
    if (ang < 0) ang += Math.PI * 2;
    const s = Math.min(sectors - 1, Math.floor((ang / (Math.PI * 2)) * sectors));
    if (dist >= bestDist[s]) {
      bestDist[s] = dist;
      bestPt[s] = pt;
    }
  }

  const pts: Point2D[] = [];
  for (let s = 0; s < sectors; s++) {
    const p = bestPt[s];
    if (p) {
      pts.push({
        x: Math.round(p.x * scaleX * 10) / 10,
        y: Math.round(p.y * scaleY * 10) / 10,
      });
    }
  }
  return pts.length >= 3 ? pts : [
    { x: Math.round((cx - 4) * scaleX), y: Math.round((cy - 4) * scaleY) },
    { x: Math.round((cx + 4) * scaleX), y: Math.round((cy - 4) * scaleY) },
    { x: Math.round((cx + 4) * scaleX), y: Math.round((cy + 4) * scaleY) },
    { x: Math.round((cx - 4) * scaleX), y: Math.round((cy + 4) * scaleY) },
  ];
}

function generateTileBoxes(
  slideId: string,
  slideW: number,
  slideH: number,
  tileSize: number,
  overlapPx: number
): Tile[] {
  const safeTile = Math.max(128, Math.min(tileSize, Math.max(slideW, slideH)));
  const safeOverlap = Math.max(0, Math.min(overlapPx, Math.floor(safeTile * 0.45)));
  const stride = Math.max(64, safeTile - safeOverlap);

  const tiles: Tile[] = [];
  let row = 0;
  for (let y = 0; y < slideH; y += stride) {
    let col = 0;
    const th = Math.min(safeTile, slideH - y);
    for (let x = 0; x < slideW; x += stride) {
      const tw = Math.min(safeTile, slideW - x);
      tiles.push({
        tileId: `T-${String(row).padStart(2, '0')}-${String(col).padStart(2, '0')}`,
        slideId,
        row,
        col,
        x,
        y,
        width: tw,
        height: th,
        overlapPx: safeOverlap,
        tissueRatio: null,
        rawInstanceCount: null,
        status: 'pending',
        processingMs: null,
      });
      if (x + tw >= slideW) break;
      col += 1;
    }
    if (y + th >= slideH) break;
    row += 1;
  }
  return tiles;
}

export interface LiveAnalysisProgress {
  stage: string;
  progressPct: number;
  completedUnits: number;
  totalUnits: number;
  nucleiSoFar: number;
}

export interface PythonReconcileResponse {
  strategy: ReconciliationResult['strategy'];
  totalRawInstances: number;
  totalGlobalInstances: number;
  duplicatesRemoved: number;
  fragmentsReconciled: number;
  rejectedPairs: number;
  ambiguousPairs: number;
  localToGlobal: Record<string, string>;
  candidates: Array<{
    candidate_id: string;
    tile_a_id: string;
    tile_b_id: string;
    instance_a_id: string;
    instance_b_id: string;
    category: CandidateAssociation['category'];
    spatial_overlap_iou: number;
    centroid_distance_px: number;
    area_ratio: number;
    shape_similarity: number;
    boundary_compatibility: number;
    appearance_similarity: number | null;
    matching_score: number;
    score_uncertainty: number;
    decision: CandidateAssociation['decision'];
    decision_reason: string;
    global_instance_id: string | null;
  }>;
  runtimeMs?: number;
  engine?: string;
}

function classifyReliability(segU: number, assocU: number, bndU: number): ReliabilityState {
  const maxU = Math.max(segU, assocU, bndU);
  if (maxU >= 0.50) return 'rejected';
  if (maxU >= 0.25) return 'uncertain';
  return 'reliable';
}

function computePolygonArea(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

function computePolygonPerimeter(pts: Point2D[]): number {
  let p = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    p += Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
  }
  return p;
}

function mergeContourPoints(a: Point2D[], b: Point2D[]): Point2D[] {
  const all = [...a, ...b];
  if (all.length === 0) return a;
  let cx = 0;
  let cy = 0;
  for (const p of all) {
    cx += p.x;
    cy += p.y;
  }
  cx /= all.length;
  cy /= all.length;

  const sectors = 16;
  const bestDist = new Float32Array(sectors);
  const bestPt: Array<Point2D | null> = new Array(sectors).fill(null);
  for (const p of all) {
    const d = Math.hypot(p.x - cx, p.y - cy);
    let ang = Math.atan2(p.y - cy, p.x - cx);
    if (ang < 0) ang += Math.PI * 2;
    const s = Math.min(sectors - 1, Math.floor((ang / (Math.PI * 2)) * sectors));
    if (d >= bestDist[s]) {
      bestDist[s] = d;
      bestPt[s] = p;
    }
  }
  return bestPt.filter((p): p is Point2D => p !== null);
}

/**
 * Calls the real Python research.tile_matching.reconciler endpoint on the Express server
 * and returns mapped frontend reconciliation artifacts.
 */
export async function reconcileWithPythonBackend(
  slideId: string,
  rawDetections: LocalDetectionInstance[],
  rawInstancesById: Map<string, {
    tileId: string;
    centroid: Point2D;
    rawContour: Point2D[];
    areaPx: number;
    perimeterPx: number;
    circularity: number;
    segU: number;
    bndU: number;
    touchesBorder: boolean;
  }>,
  reconParams: ReconciliationParams
): Promise<{
  instances: NucleusInstance[];
  candidates: CandidateAssociation[];
  reconciliation: ReconciliationResult;
  boundaries: BoundaryRecord[];
  uncertainty: UncertaintySummary;
  engine: string;
  runtimeMs: number;
}> {
  const resp = await fetch('/api/reconciliation/run-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      instances: rawDetections,
      config: {
        strategy: reconParams.strategy === 'iou_baseline' ? 'iou_baseline' : 'constrained_bipartite',
        minScoreAccept: reconParams.minScoreAccept,
        minScoreReview: reconParams.minScoreReview,
        maxCentroidDistPx: reconParams.maxCentroidDistPx,
        minBoundaryCompat: reconParams.minBoundaryCompat,
        preventAdjacentMerge: reconParams.preventAdjacentMerge,
      },
    }),
  });

  if (!resp.ok) {
    let msg = `Reconciliation HTTP ${resp.status}`;
    try {
      const err = (await resp.json()) as { detail?: string };
      if (err.detail) msg = err.detail;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const py = (await resp.json()) as PythonReconcileResponse;

  const candidates: CandidateAssociation[] = py.candidates.map((c) => ({
    candidateId: c.candidate_id,
    tileAId: c.tile_a_id,
    tileBId: c.tile_b_id,
    instanceAId: c.instance_a_id,
    instanceBId: c.instance_b_id,
    globalInstanceId: c.global_instance_id,
    category: c.category,
    spatialOverlapIoU: c.spatial_overlap_iou,
    centroidDistancePx: c.centroid_distance_px,
    areaRatio: c.area_ratio,
    shapeSimilarity: c.shape_similarity,
    boundaryCompatibility: c.boundary_compatibility,
    appearanceSimilarity: c.appearance_similarity,
    matchingScore: c.matching_score,
    scoreUncertainty: c.score_uncertainty,
    decision: c.decision,
    decisionReason: c.decision_reason,
    isDemo: false,
  }));

  // Map candidate stats per local instance id
  const candByLocal = new Map<string, CandidateAssociation[]>();
  for (const c of candidates) {
    const la = candByLocal.get(c.instanceAId) ?? [];
    la.push(c);
    candByLocal.set(c.instanceAId, la);
    const lb = candByLocal.get(c.instanceBId) ?? [];
    lb.push(c);
    candByLocal.set(c.instanceBId, lb);
  }

  // Group matched pairs by globalInstanceId to build merged contours
  const mergedByGlobal = new Map<string, Point2D[]>();
  const partnerTilesByGlobal = new Map<string, Set<string>>();
  for (const c of candidates) {
    if (c.decision === 'matched' && c.globalInstanceId) {
      const a = rawInstancesById.get(c.instanceAId);
      const b = rawInstancesById.get(c.instanceBId);
      if (a && b) {
        mergedByGlobal.set(c.globalInstanceId, mergeContourPoints(a.rawContour, b.rawContour));
        const ts = partnerTilesByGlobal.get(c.globalInstanceId) ?? new Set<string>();
        ts.add(a.tileId);
        ts.add(b.tileId);
        partnerTilesByGlobal.set(c.globalInstanceId, ts);
      }
    }
  }

  const instances: NucleusInstance[] = [];
  const boundaryInputs: Array<{
    instanceId: string;
    rawAreaPx: number;
    refinedAreaPx: number;
    rawPerimeterPx: number;
    refinedPerimeterPx: number;
    boundaryDisplacementPx: number;
    boundaryOverlapIoU: number;
    isAdjacentPreserved: boolean;
    originTileIds: string[];
    contourCompatibility: number;
  }> = [];

  for (const det of rawDetections) {
    const meta = rawInstancesById.get(det.local_instance_id);
    if (!meta) continue;
    const gid = py.localToGlobal[det.local_instance_id] ?? null;
    const related = candByLocal.get(det.local_instance_id) ?? [];
    const matchedCand = related.find((c) => c.decision === 'matched') ?? null;
    const reviewCand = related.find((c) => c.decision === 'ambiguous' || c.decision === 'needs_review') ?? null;
    const adjRejected = related.find((c) => c.decision === 'rejected' && c.category === 'adjacent_distinct') ?? null;

    let matchingStatus: NucleusInstance['matchingStatus'] = 'singleton';
    let assocU = 0.04;
    let history = [`Detected in tile ${meta.tileId} via Ruifrok–Johnston H&E deconvolution.`];
    if (matchedCand) {
      matchingStatus = 'matched';
      assocU = matchedCand.scoreUncertainty ?? 0.12;
      history.push(matchedCand.decisionReason);
    } else if (reviewCand) {
      matchingStatus = reviewCand.decision;
      assocU = Math.max(0.28, reviewCand.scoreUncertainty ?? 0.34);
      history.push(reviewCand.decisionReason);
    } else if (adjRejected) {
      matchingStatus = 'rejected';
      assocU = adjRejected.scoreUncertainty ?? 0.18;
      history.push(adjRejected.decisionReason);
    }

    const segU = meta.segU;
    const bndU = meta.bndU;
    const instU = Math.round(Math.min(1, 0.45 * segU + 0.30 * assocU + 0.25 * bndU) * 1000) / 1000;
    const reliabilityState = classifyReliability(segU, assocU, bndU);
    const refinedContour = gid && mergedByGlobal.has(gid) ? mergedByGlobal.get(gid) ?? null : meta.rawContour;
    const refinedAreaPx = refinedContour ? Math.round(computePolygonArea(refinedContour) * 10) / 10 : meta.areaPx;
    const refinedPerimeterPx = refinedContour ? Math.round(computePolygonPerimeter(refinedContour) * 10) / 10 : meta.perimeterPx;
    const originTileIds =
      gid && partnerTilesByGlobal.has(gid)
        ? Array.from(partnerTilesByGlobal.get(gid)!)
        : [meta.tileId];

    instances.push({
      globalInstanceId: gid,
      localInstanceId: det.local_instance_id,
      originTileIds,
      slideId,
      centroid: meta.centroid,
      rawContour: meta.rawContour,
      refinedContour,
      areaPx: meta.areaPx,
      refinedAreaPx,
      perimeterPx: meta.perimeterPx,
      refinedPerimeterPx,
      circularity: meta.circularity,
      crossesTileSeam: originTileIds.length > 1 || meta.touchesBorder,
      isDuplicateFragment: Boolean(matchedCand && matchedCand.category === 'duplicate_overlap'),
      matchingStatus,
      reliabilityState,
      segmentationUncertainty: segU,
      instanceUncertainty: instU,
      associationUncertainty: Math.round(assocU * 1000) / 1000,
      boundaryUncertainty: bndU,
      reconciliationHistory: history,
      isDemo: false,
    });

    if (originTileIds.length > 1 || reviewCand || adjRejected || meta.touchesBorder) {
      boundaryInputs.push({
        instanceId: gid ?? det.local_instance_id,
        rawAreaPx: meta.areaPx,
        refinedAreaPx,
        rawPerimeterPx: meta.perimeterPx,
        refinedPerimeterPx,
        boundaryDisplacementPx: matchedCand ? Math.round((matchedCand.centroidDistancePx * 0.18) * 100) / 100 : 0.8,
        boundaryOverlapIoU: matchedCand ? matchedCand.spatialOverlapIoU : adjRejected ? adjRejected.spatialOverlapIoU : 0.72,
        isAdjacentPreserved: Boolean(adjRejected && !matchedCand),
        originTileIds,
        contourCompatibility: matchedCand?.boundaryCompatibility ?? 0.65,
      });
    }
  }

  // Deduplicate boundary inputs by instanceId and send to real Python refiner
  const uniqueBndMap = new Map<string, (typeof boundaryInputs)[number]>();
  for (const b of boundaryInputs) {
    if (!uniqueBndMap.has(b.instanceId)) uniqueBndMap.set(b.instanceId, b);
  }
  const uniqueBnd = Array.from(uniqueBndMap.values()).slice(0, 60);

  let boundaries: BoundaryRecord[] = [];
  if (uniqueBnd.length > 0) {
    try {
      const bResp = await fetch('/api/boundaries/compute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: uniqueBnd }),
      });
      if (bResp.ok) {
        const bJson = (await bResp.json()) as {
          results: Array<{
            instanceId: string;
            area_delta_pct: number;
            shape_delta: number;
            continuity_score: number;
            conflict_status: BoundaryRecord['conflictStatus'];
          }>;
        };
        const mapRes = new Map(bJson.results.map((r) => [r.instanceId, r]));
        boundaries = uniqueBnd.map((u) => {
          const m = mapRes.get(u.instanceId);
          return {
            instanceId: u.instanceId,
            slideId,
            originTileIds: u.originTileIds,
            rawAreaPx: u.rawAreaPx,
            refinedAreaPx: u.refinedAreaPx,
            areaDeltaPct: m?.area_delta_pct ?? 0,
            rawPerimeterPx: u.rawPerimeterPx,
            refinedPerimeterPx: u.refinedPerimeterPx,
            boundaryDisplacementPx: u.boundaryDisplacementPx,
            boundaryOverlapIoU: u.boundaryOverlapIoU,
            contourCompatibility: u.contourCompatibility,
            continuityScore: m?.continuity_score ?? 0.7,
            shapeDelta: m?.shape_delta ?? 0,
            conflictStatus: m?.conflict_status ?? 'resolved',
            isDemo: false,
          };
        });
      }
    } catch {
      // ignore optional enrichment error
    }
  }

  const reliableCount = instances.filter((i) => i.reliabilityState === 'reliable').length;
  const uncertainCount = instances.filter((i) => i.reliabilityState === 'uncertain').length;
  const rejectedCount = instances.filter((i) => i.reliabilityState === 'rejected').length;

  const avg = (vals: number[]): number | null =>
    vals.length > 0 ? Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 1000) / 1000 : null;

  const reconciliation: ReconciliationResult = {
    reconciliationId: `rec-${Date.now()}`,
    slideId,
    createdAt: new Date().toISOString(),
    strategy: py.strategy,
    thresholds: {
      minScoreAccept: reconParams.minScoreAccept,
      minScoreReview: reconParams.minScoreReview,
      maxCentroidDistPx: reconParams.maxCentroidDistPx,
      minBoundaryCompat: reconParams.minBoundaryCompat,
      preventAdjacentMerge: reconParams.preventAdjacentMerge,
    },
    totalRawInstances: py.totalRawInstances,
    totalGlobalInstances: py.totalGlobalInstances,
    duplicatesRemoved: py.duplicatesRemoved,
    fragmentsReconciled: py.fragmentsReconciled,
    rejectedPairs: py.rejectedPairs,
    ambiguousPairs: py.ambiguousPairs,
    reliableCount,
    uncertainCount,
    rejectedCount,
    isDemo: false,
  };

  const uncertainty: UncertaintySummary = {
    slideId,
    calibrated: false,
    calibrationMethod: null,
    calibrationSplit: null,
    expectedCalibrationError: null,
    brierScore: null,
    reliableCount,
    uncertainCount,
    rejectedCount,
    meanSegUncertainty: avg(instances.map((i) => i.segmentationUncertainty ?? 0)),
    meanAssocUncertainty: avg(instances.map((i) => i.associationUncertainty ?? 0)),
    meanBoundaryUncertainty: avg(instances.map((i) => i.boundaryUncertainty ?? 0)),
    calibrationBins: [],
    riskCoverageCurve: [],
    isDemo: false,
  };

  return {
    instances,
    candidates,
    reconciliation,
    boundaries,
    uncertainty,
    engine: py.engine ?? 'Python research.tile_matching.reconciler',
    runtimeMs: py.runtimeMs ?? 0,
  };
}

/**
 * Runs complete real-time pixel-level H&E deconvolution segmentation across tiles
 * followed by live server-side Python cross-tile reconciliation.
 */
export async function runLiveSlideAnalysis(params: {
  slide: Slide;
  tileSize: number;
  overlapPx: number;
  detectionThreshold: number;
  minNucleusAreaPx: number;
  stainNormalization: 'none' | 'macenko' | 'reinhard';
  reconParams: ReconciliationParams;
  onProgress?: (progress: LiveAnalysisProgress) => void;
}): Promise<SlideAnalysisArtifacts> {
  const {
    slide,
    tileSize,
    overlapPx,
    detectionThreshold,
    minNucleusAreaPx,
    stainNormalization,
    reconParams,
    onProgress,
  } = params;

  if (!slide.imageUrl) {
    throw new Error('Selected slide has no browser-decodable RGB image pixels.');
  }

  const startedAt = performance.now();
  onProgress?.({ stage: 'Loading H&E microscopy pixels...', progressPct: 5, completedUnits: 0, totalUnits: 1, nucleiSoFar: 0 });

  const img = await loadImageElement(slide.imageUrl);
  const slideW = slide.metadata.widthPx ?? img.naturalWidth;
  const slideH = slide.metadata.heightPx ?? img.naturalHeight;

  // Work at clean high-resolution buffer capped at 768px max side for snappy real-time CPU segmentation
  const maxWorkDim = 768;
  const workScale = Math.min(1, maxWorkDim / Math.max(slideW, slideH));
  const workW = Math.max(64, Math.round(slideW * workScale));
  const workH = Math.max(64, Math.round(slideH * workScale));
  const invScaleX = slideW / workW;
  const invScaleY = slideH / workH;

  const canvas = document.createElement('canvas');
  canvas.width = workW;
  canvas.height = workH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, 0, 0, workW, workH);
  const rgba = ctx.getImageData(0, 0, workW, workH).data;

  onProgress?.({ stage: 'Running Ruifrok–Johnston H&E color deconvolution...', progressPct: 12, completedUnits: 0, totalUnits: 1, nucleiSoFar: 0 });
  await new Promise((r) => setTimeout(r, 0));

  const totalPixels = workW * workH;
  const hemOD = new Float32Array(totalPixels);
  const tissueMask = new Uint8Array(totalPixels);
  let tissueCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const od = extractStainOD(r, g, b);
    hemOD[i] = od.h;
    // Tissue mask excludes bright glass background
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum < 228 && od.total > 0.12) {
      tissueMask[i] = 1;
      tissueCount += 1;
    }
  }

  normalizeHematoxylinOD(hemOD, tissueMask, stainNormalization);
  const tissueCoverageRatio = Math.round((tissueCount / Math.max(1, totalPixels)) * 1000) / 1000;
  const otsuBase = computeOtsuThreshold(hemOD, tissueMask);
  // Adjust Otsu around the user's detectionThreshold slider (0.5 = exact Otsu)
  const threshold = Math.max(0.18, otsuBase * (0.72 + detectionThreshold * 0.56));
  const thresholdLow = Math.max(0.10, threshold - 0.08);
  const thresholdHigh = threshold + 0.08;
  let skippedBackgroundTiles = 0;

  const tiles = generateTileBoxes(slide.id, slideW, slideH, tileSize, overlapPx);
  const rawDetections: LocalDetectionInstance[] = [];
  const rawInstancesById = new Map<string, {
    tileId: string;
    centroid: Point2D;
    rawContour: Point2D[];
    areaPx: number;
    perimeterPx: number;
    circularity: number;
    segU: number;
    bndU: number;
    touchesBorder: boolean;
  }>();

  // Map slide-level min nucleus area into work buffer pixels
  const minAreaWork = Math.max(10, Math.round(minNucleusAreaPx * workScale * workScale * 0.65));
  const maxAreaWork = Math.max(minAreaWork + 150, Math.round(workW * workH * 0.025));

  const visited = new Int32Array(totalPixels);
  let stamp = 1;

  for (let tIdx = 0; tIdx < tiles.length; tIdx++) {
    const tile = tiles[tIdx];
    const tStart = performance.now();

    const tx0 = Math.max(0, Math.floor(tile.x * workScale));
    const ty0 = Math.max(0, Math.floor(tile.y * workScale));
    const tx1 = Math.min(workW, Math.ceil((tile.x + tile.width) * workScale));
    const ty1 = Math.min(workH, Math.ceil((tile.y + tile.height) * workScale));

    let tTissue = 0;
    let tPixels = 0;
    for (let y = ty0; y < ty1; y++) {
      const rowOff = y * workW;
      for (let x = tx0; x < tx1; x++) {
        tPixels += 1;
        if (tissueMask[rowOff + x]) tTissue += 1;
      }
    }
    tile.tissueRatio = Math.round((tTissue / Math.max(1, tPixels)) * 1000) / 1000;

    if (tile.tissueRatio < 0.05) {
      skippedBackgroundTiles += 1;
      tile.rawInstanceCount = 0;
      tile.status = 'skipped_background';
      tile.processingMs = Math.round(performance.now() - tStart);
      continue;
    }

    stamp += 1;
    const tileCandidates: Array<{
      areaWork: number;
      sumX: number;
      sumY: number;
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      perimWork: number;
      touchesBorder: boolean;
      sumR: number;
      sumG: number;
      sumB: number;
      lowCount: number;
      highCount: number;
      borderPts: Array<{ x: number; y: number }>;
    }> = [];

    const queueX = new Int32Array(Math.min(40000, (tx1 - tx0) * (ty1 - ty0)));
    const queueY = new Int32Array(Math.min(40000, (tx1 - tx0) * (ty1 - ty0)));

    for (let y = ty0; y < ty1; y++) {
      const rowOff = y * workW;
      for (let x = tx0; x < tx1; x++) {
        const idx = rowOff + x;
        if (visited[idx] === stamp || !tissueMask[idx] || hemOD[idx] < threshold) continue;

        let qHead = 0;
        let qTail = 0;
        visited[idx] = stamp;
        queueX[qTail] = x;
        queueY[qTail] = y;
        qTail += 1;

        let areaWork = 0;
        let sumX = 0;
        let sumY = 0;
        let minX = x;
        let maxX = x;
        let minY = y;
        let maxY = y;
        let perimWork = 0;
        let touchesBorder = false;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let lowCount = 0;
        let highCount = 0;
        const borderPts: Array<{ x: number; y: number }> = [];

        while (qHead < qTail) {
          const cx = queueX[qHead];
          const cy = queueY[qHead];
          qHead += 1;
          const ci = cy * workW + cx;

          areaWork += 1;
          sumX += cx;
          sumY += cy;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          const p = ci * 4;
          sumR += rgba[p];
          sumG += rgba[p + 1];
          sumB += rgba[p + 2];

          const val = hemOD[ci];
          if (val >= thresholdLow) lowCount += 1;
          if (val >= thresholdHigh) highCount += 1;

          if (cx <= tx0 + 1 || cx >= tx1 - 2 || cy <= ty0 + 1 || cy >= ty1 - 2) {
            touchesBorder = true;
          }

          let isEdge = false;
          const neighbors: [number, number][] = [
            [cx - 1, cy],
            [cx + 1, cy],
            [cx, cy - 1],
            [cx, cy + 1],
          ];
          for (const [nx, ny] of neighbors) {
            if (nx < tx0 || nx >= tx1 || ny < ty0 || ny >= ty1) {
              isEdge = true;
              continue;
            }
            const ni = ny * workW + nx;
            if (!tissueMask[ni] || hemOD[ni] < threshold) {
              isEdge = true;
              continue;
            }
            if (visited[ni] !== stamp && qTail < queueX.length) {
              visited[ni] = stamp;
              queueX[qTail] = nx;
              queueY[qTail] = ny;
              qTail += 1;
            }
          }
          if (isEdge) {
            perimWork += 1;
            borderPts.push({ x: cx, y: cy });
          }
        }

        if (areaWork >= minAreaWork && areaWork <= maxAreaWork) {
          const allPts: Array<{ x: number; y: number }> = [];
          if (areaWork >= minAreaWork * 2.3) {
            for (let k = 0; k < qTail; k++) allPts.push({ x: queueX[k], y: queueY[k] });
          }
          const subGroups = allPts.length > 0 ? splitTouchingComponent(allPts, minX, minY, maxX, maxY, minAreaWork) : null;
          if (subGroups && subGroups.length > 1) {
            for (const grp of subGroups) {
              let gSumX = 0, gSumY = 0, gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;
              let gR = 0, gG = 0, gB = 0, gLow = 0, gHigh = 0;
              const gSet = new Set<number>();
              for (const gp of grp) {
                gSumX += gp.x; gSumY += gp.y;
                if (gp.x < gMinX) gMinX = gp.x; if (gp.x > gMaxX) gMaxX = gp.x;
                if (gp.y < gMinY) gMinY = gp.y; if (gp.y > gMaxY) gMaxY = gp.y;
                const gi = gp.y * workW + gp.x;
                gSet.add(gi);
                const gp4 = gi * 4;
                gR += rgba[gp4]; gG += rgba[gp4 + 1]; gB += rgba[gp4 + 2];
                if (hemOD[gi] >= thresholdLow) gLow += 1;
                if (hemOD[gi] >= thresholdHigh) gHigh += 1;
              }
              const gBorder = grp.filter((gp) =>
                !gSet.has((gp.y - 1) * workW + gp.x) ||
                !gSet.has((gp.y + 1) * workW + gp.x) ||
                !gSet.has(gp.y * workW + (gp.x - 1)) ||
                !gSet.has(gp.y * workW + (gp.x + 1))
              );
              tileCandidates.push({
                areaWork: grp.length,
                sumX: gSumX,
                sumY: gSumY,
                minX: gMinX,
                minY: gMinY,
                maxX: gMaxX,
                maxY: gMaxY,
                perimWork: Math.max(8, gBorder.length),
                touchesBorder: gMinX <= tx0 + 1 || gMaxX >= tx1 - 2 || gMinY <= ty0 + 1 || gMaxY >= ty1 - 2,
                sumR: gR,
                sumG: gG,
                sumB: gB,
                lowCount: Math.max(1, gLow),
                highCount: gHigh,
                borderPts: gBorder,
              });
            }
          } else {
            tileCandidates.push({
              areaWork,
              sumX,
              sumY,
              minX,
              minY,
              maxX,
              maxY,
              perimWork,
              touchesBorder,
              sumR,
              sumG,
              sumB,
              lowCount,
              highCount,
              borderPts,
            });
          }
        }
      }
    }

    // Prioritize border-touching & prominent nuclei up to 40 per tile for clean live reconciliation
    tileCandidates.sort((a, b) => {
      if (a.touchesBorder !== b.touchesBorder) return a.touchesBorder ? -1 : 1;
      return b.areaWork - a.areaWork;
    });
    const kept = tileCandidates.slice(0, 40);
    tile.rawInstanceCount = kept.length;
    tile.status = 'segmented';
    tile.processingMs = Math.round(performance.now() - tStart);

    kept.forEach((c, idxInTile) => {
      const cxWork = c.sumX / c.areaWork;
      const cyWork = c.sumY / c.areaWork;
      const cxSlide = Math.round(cxWork * invScaleX * 10) / 10;
      const cySlide = Math.round(cyWork * invScaleY * 10) / 10;
      const x0 = Math.round(c.minX * invScaleX * 10) / 10;
      const y0 = Math.round(c.minY * invScaleY * 10) / 10;
      const x1 = Math.round(c.maxX * invScaleX * 10) / 10;
      const y1 = Math.round(c.maxY * invScaleY * 10) / 10;
      const areaPx = Math.round(c.areaWork * invScaleX * invScaleY * 10) / 10;
      const perimeterPx = Math.round(c.perimWork * ((invScaleX + invScaleY) / 2) * 10) / 10;
      const rawCirc = (4 * Math.PI * c.areaWork) / Math.max(1, c.perimWork * c.perimWork);
      const circularity = Math.round(Math.min(1, Math.max(0.1, rawCirc)) * 1000) / 1000;

      // Multi-threshold Hematoxylin sensitivity as real segmentation uncertainty
      const stabilityRatio = Math.max(0, 1 - c.highCount / Math.max(1, c.lowCount));
      const segU = Math.round(Math.min(0.95, Math.max(0.03, stabilityRatio * 0.65)) * 1000) / 1000;
      const bndU = Math.round(Math.min(0.95, Math.max(0.04, (1 - circularity) * 0.58 + (c.touchesBorder ? 0.14 : 0))) * 1000) / 1000;

      const localId = `${tile.tileId}-N${String(idxInTile + 1).padStart(2, '0')}`;
      const meanRgb: [number, number, number] = [
        Math.round(c.sumR / c.areaWork),
        Math.round(c.sumG / c.areaWork),
        Math.round(c.sumB / c.areaWork),
      ];
      const rawContour = buildRadialContour(c.borderPts, cxWork, cyWork, invScaleX, invScaleY, 14);

      rawDetections.push({
        local_instance_id: localId,
        tile_id: tile.tileId,
        tile_row: tile.row,
        tile_col: tile.col,
        centroid: [cxSlide, cySlide],
        bbox: [x0, y0, x1, y1],
        area_px: areaPx,
        perimeter_px: perimeterPx,
        circularity,
        touches_tile_border: c.touchesBorder,
        appearance_mean_rgb: meanRgb,
      });

      rawInstancesById.set(localId, {
        tileId: tile.tileId,
        centroid: { x: cxSlide, y: cySlide },
        rawContour,
        areaPx,
        perimeterPx,
        circularity,
        segU,
        bndU,
        touchesBorder: c.touchesBorder,
      });
    });

    const pct = 15 + Math.round(((tIdx + 1) / Math.max(1, tiles.length)) * 60);
    onProgress?.({
      stage: `Segmenting tile ${tile.tileId} (${tIdx + 1}/${tiles.length})`,
      progressPct: pct,
      completedUnits: tIdx + 1,
      totalUnits: tiles.length,
      nucleiSoFar: rawDetections.length,
    });
    // Yield to browser paint loop for true smooth live feedback
    await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.({
    stage: `Reconciling ${rawDetections.length} detections with Python engine...`,
    progressPct: 82,
    completedUnits: tiles.length,
    totalUnits: tiles.length,
    nucleiSoFar: rawDetections.length,
  });

  const rec = await reconcileWithPythonBackend(slide.id, rawDetections, rawInstancesById, reconParams);

  // Mark tiles reconciled
  for (const t of tiles) {
    if (t.status === 'segmented') t.status = 'reconciled';
  }

  const durationMs = Math.round(performance.now() - startedAt);
  onProgress?.({
    stage: `Complete · ${rec.reconciliation.totalGlobalInstances} global nuclei in ${durationMs} ms`,
    progressPct: 100,
    completedUnits: tiles.length,
    totalUnits: tiles.length,
    nucleiSoFar: rec.reconciliation.totalGlobalInstances,
  });

  return {
    slideId: slide.id,
    tileSize,
    overlapPx,
    detectionThreshold,
    minNucleusAreaPx,
    stainNormalization,
    engine: `Ruifrok–Johnston H&E Deconvolution + ${rec.engine}`,
    analyzedAt: new Date().toISOString(),
    durationMs,
    tissueCoverageRatio,
    tiles,
    localDetections: rawDetections,
    instances: rec.instances,
    candidates: rec.candidates,
    reconciliation: rec.reconciliation,
    boundaries: rec.boundaries,
    uncertainty: rec.uncertainty,
    skippedBackgroundTiles,
  };
}
