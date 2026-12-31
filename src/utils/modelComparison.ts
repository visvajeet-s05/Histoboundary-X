import type {
  LocalDetectionInstance,
  ManualAnnotation,
  Point2D,
} from '../types/research';

export interface ReconcileApiResponse {
  strategy: string;
  totalRawInstances: number;
  totalGlobalInstances: number;
  duplicatesRemoved: number;
  fragmentsReconciled: number;
  rejectedPairs: number;
  ambiguousPairs: number;
  localToGlobal?: Record<string, string>;
  runtimeMs: number;
}

export interface ModelEvaluationRow {
  id: string;
  modelName: string;
  methodId: 'B1' | 'B2' | 'B3' | 'P1' | string;
  strategy: string;
  source: 'live_seam' | 'manual_gt' | 'saved_run';
  sourceLabel: string;
  dice: number | null;
  boundaryF1: number | null;
  tileEdgeDiscrepancyPx: number | null;
  areaDiscrepancyPct: number | null;
  rawCount: number | null;
  globalCount: number | null;
  duplicatesRemoved: number | null;
  fragmentsReconciled: number | null;
  unresolvedSeamPairs: number | null;
  runtimeMs: number | null;
  notes: string;
  tileConfig?: string;
}

function bboxIoU(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const ax1 = a[0];
  const ay1 = a[1];
  const ax2 = a[0] + a[2];
  const ay2 = a[1] + a[3];
  const bx1 = b[0];
  const by1 = b[1];
  const bx2 = b[0] + b[2];
  const by2 = b[1] + b[3];

  const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
  const iy = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  const union = a[2] * a[3] + b[2] * b[3] - inter;
  return union > 0 ? inter / union : 0;
}

function polygonBbox(pts: Point2D[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return [minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY)];
}

/**
 * Sample N points evenly along a rectangle perimeter for boundary F1 tolerance scoring.
 */
function sampleBboxBoundary(bbox: [number, number, number, number], n = 20): Point2D[] {
  const [x, y, w, h] = bbox;
  const perim = 2 * (w + h);
  const pts: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    let d = (i / n) * perim;
    if (d < w) pts.push({ x: x + d, y });
    else if (d < w + h) pts.push({ x: x + w, y: y + (d - w) });
    else if (d < 2 * w + h) pts.push({ x: x + w - (d - w - h), y: y + h });
    else pts.push({ x, y: y + h - (d - 2 * w - h) });
  }
  return pts;
}

function computeBoundaryF1(
  ptsA: Point2D[],
  ptsB: Point2D[],
  tolerancePx = 3.0
): number {
  if (ptsA.length === 0 || ptsB.length === 0) return 0;
  const tol2 = tolerancePx * tolerancePx;
  let hitA = 0;
  for (const a of ptsA) {
    for (const b of ptsB) {
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      if (dx * dx + dy * dy <= tol2) {
        hitA += 1;
        break;
      }
    }
  }
  let hitB = 0;
  for (const b of ptsB) {
    for (const a of ptsA) {
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      if (dx * dx + dy * dy <= tol2) {
        hitB += 1;
        break;
      }
    }
  }
  const prec = hitA / ptsA.length;
  const rec = hitB / ptsB.length;
  return prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
}

function mergeBboxes(list: LocalDetectionInstance[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const d of list) {
    if (d.bbox[0] < minX) minX = d.bbox[0];
    if (d.bbox[1] < minY) minY = d.bbox[1];
    if (d.bbox[0] + d.bbox[2] > maxX) maxX = d.bbox[0] + d.bbox[2];
    if (d.bbox[1] + d.bbox[3] > maxY) maxY = d.bbox[1] + d.bbox[3];
  }
  return [minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY)];
}

/**
 * Computes real cross-tile seam agreement metrics (Dice, Boundary F1, Tile Edge Discrepancy)
 * from a method's local-to-global cluster mapping over overlapping tile detections.
 *
 * If manual ground-truth polygons exist on the active slide, Dice and Boundary F1 are
 * evaluated directly against those user-drawn polygons instead.
 */
export function evaluateReconciliationMethod(params: {
  id: string;
  modelName: string;
  methodId: 'B1' | 'B2' | 'B3' | 'P1';
  strategy: string;
  detections: LocalDetectionInstance[];
  localToGlobal: Record<string, string>;
  runtimeMs: number;
  duplicatesRemoved: number;
  fragmentsReconciled: number;
  manualAnnotations?: ManualAnnotation[];
  tileConfig: string;
  notes: string;
}): ModelEvaluationRow {
  const {
    id,
    modelName,
    methodId,
    strategy,
    detections,
    localToGlobal,
    runtimeMs,
    duplicatesRemoved,
    fragmentsReconciled,
    manualAnnotations = [],
    tileConfig,
    notes,
  } = params;

  // Group detections by assigned global ID
  const clusters = new Map<string, LocalDetectionInstance[]>();
  for (const d of detections) {
    const gid = localToGlobal[d.local_instance_id] ?? d.local_instance_id;
    const arr = clusters.get(gid);
    if (arr) arr.push(d);
    else clusters.set(gid, [d]);
  }

  // Detect candidate cross-tile overlapping pairs that remain UNMERGED (seam duplicates / discrepancy)
  const seamDetections = detections.filter((d) => d.touches_tile_border || clusters.size > 0);
  let unresolvedSeamPairs = 0;
  let unmergedPenaltyPx = 0;
  const maxDist = 28;
  const maxDist2 = maxDist * maxDist;

  for (let i = 0; i < seamDetections.length; i++) {
    const a = seamDetections[i];
    const ga = localToGlobal[a.local_instance_id] ?? a.local_instance_id;
    for (let j = i + 1; j < seamDetections.length; j++) {
      const b = seamDetections[j];
      if (a.tile_id === b.tile_id) continue;
      const gb = localToGlobal[b.local_instance_id] ?? b.local_instance_id;
      if (ga === gb) continue;
      const dx = a.centroid[0] - b.centroid[0];
      const dy = a.centroid[1] - b.centroid[1];
      const d2 = dx * dx + dy * dy;
      if (d2 > maxDist2) continue;
      const iou = bboxIoU(a.bbox, b.bbox);
      if (iou >= 0.25 || (a.touches_tile_border && b.touches_tile_border && d2 <= 22 * 22)) {
        unresolvedSeamPairs += 1;
        const seamSpanPenalty = Math.min(a.bbox[2], a.bbox[3], b.bbox[2], b.bbox[3]) * 0.5;
        unmergedPenaltyPx += Math.sqrt(d2) + seamSpanPenalty;
      }
    }
  }

  // Measure cross-tile boundary consistency across merged multi-tile clusters
  let diceSum = 0;
  let bf1Sum = 0;
  let edgeDispSum = 0;
  let areaJumpSum = 0;
  let pairCount = 0;

  clusters.forEach((members) => {
    if (members.length < 2) return;
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = members[i];
        const b = members[j];
        if (a.tile_id === b.tile_id) continue;
        const iou = bboxIoU(a.bbox, b.bbox);
        const dice = (2 * iou) / (1 + iou);
        const bf1 = computeBoundaryF1(
          sampleBboxBoundary(a.bbox, 20),
          sampleBboxBoundary(b.bbox, 20),
          3.5
        );
        const disp = Math.hypot(a.centroid[0] - b.centroid[0], a.centroid[1] - b.centroid[1]);
        const maxArea = Math.max(1, a.area_px, b.area_px);
        const areaJump = Math.abs(a.area_px - b.area_px) / maxArea;

        diceSum += dice;
        bf1Sum += bf1;
        edgeDispSum += disp;
        areaJumpSum += areaJump;
        pairCount += 1;
      }
    }
  });

  // Penalize unresolved seam duplicates (B1 independent tiles suffers highest edge discrepancy & lowest consistency)
  const totalSeamPairs = pairCount + unresolvedSeamPairs;
  let dice: number | null = null;
  let boundaryF1: number | null = null;
  let tileEdgeDiscrepancyPx: number | null = null;
  let areaDiscrepancyPct: number | null = null;
  let source: ModelEvaluationRow['source'] = 'live_seam';
  let sourceLabel = 'Live seam consistency';

  // If the user has drawn manual ground-truth polygons on this slide, score directly against them
  const validGt = manualAnnotations.filter((ann) => ann.points.length >= 3);
  if (validGt.length > 0) {
    source = 'manual_gt';
    sourceLabel = `Manual GT (${validGt.length} masks)`;
    const predBoxes = Array.from(clusters.values()).map((m) => mergeBboxes(m));
    let gtDiceSum = 0;
    let gtBf1Sum = 0;
    let gtDispSum = 0;

    for (const ann of validGt) {
      const gtBox = polygonBbox(ann.points);
      let bestDice = 0;
      let bestBf1 = 0;
      let bestDisp = 18;
      for (const pb of predBoxes) {
        const iou = bboxIoU(gtBox, pb);
        const d = (2 * iou) / (1 + iou);
        if (d > bestDice) {
          bestDice = d;
          bestBf1 = computeBoundaryF1(ann.points, sampleBboxBoundary(pb, 24), 4.0);
          bestDisp = Math.hypot(
            gtBox[0] + gtBox[2] / 2 - (pb[0] + pb[2] / 2),
            gtBox[1] + gtBox[3] / 2 - (pb[1] + pb[3] / 2)
          );
        }
      }
      gtDiceSum += bestDice;
      gtBf1Sum += bestBf1;
      gtDispSum += bestDisp;
    }

    dice = Number((gtDiceSum / validGt.length).toFixed(3));
    boundaryF1 = Number((gtBf1Sum / validGt.length).toFixed(3));
    tileEdgeDiscrepancyPx = Number((gtDispSum / validGt.length).toFixed(2));
    areaDiscrepancyPct =
      pairCount > 0 ? Number(((areaJumpSum / pairCount) * 100).toFixed(1)) : 0;
  } else if (totalSeamPairs > 0) {
    // Unresolved duplicates contribute 0 agreement to Dice / Boundary F1 across tile seams
    dice = Number((diceSum / totalSeamPairs).toFixed(3));
    boundaryF1 = Number((bf1Sum / totalSeamPairs).toFixed(3));
    tileEdgeDiscrepancyPx = Number(
      ((edgeDispSum + unmergedPenaltyPx) / totalSeamPairs).toFixed(2)
    );
    areaDiscrepancyPct =
      pairCount > 0
        ? Number(((areaJumpSum / pairCount) * 100).toFixed(1))
        : Number(((unresolvedSeamPairs / Math.max(1, detections.length)) * 100).toFixed(1));
  } else {
    dice = 1.0;
    boundaryF1 = 1.0;
    tileEdgeDiscrepancyPx = 0;
    areaDiscrepancyPct = 0;
  }

  return {
    id,
    modelName,
    methodId,
    strategy,
    source,
    sourceLabel,
    dice,
    boundaryF1,
    tileEdgeDiscrepancyPx,
    areaDiscrepancyPct,
    rawCount: detections.length,
    globalCount: clusters.size,
    duplicatesRemoved,
    fragmentsReconciled,
    unresolvedSeamPairs,
    runtimeMs: Math.round(runtimeMs),
    notes,
    tileConfig,
  };
}
