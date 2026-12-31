import type {
  NucleusCellClass,
  NucleusInstance,
  Point2D,
  ReliabilityState,
  Slide,
} from '../types/research';

export type BatchExportFormat = 'geojson' | 'coco' | 'graphml';

export interface SlideReconciledBundle {
  slide: Slide;
  instances: NucleusInstance[];
}

export interface BatchExportOptions {
  useRefinedContours: boolean;
  includeUncertainty: boolean;
  includeReliabilityFilter: Record<ReliabilityState, boolean>;
  cocoTaxonomy: 'cell_class' | 'reliability';
  graphmlIncludeEdges: boolean;
  graphmlEdgeRadiusPx: number;
}

export const DEFAULT_BATCH_EXPORT_OPTIONS: BatchExportOptions = {
  useRefinedContours: true,
  includeUncertainty: true,
  includeReliabilityFilter: {
    reliable: true,
    uncertain: true,
    rejected: false,
  },
  cocoTaxonomy: 'cell_class',
  graphmlIncludeEdges: true,
  graphmlEdgeRadiusPx: 52,
};

const CELL_CLASS_LIST: NucleusCellClass[] = [
  'unclassified',
  'tumor',
  'lymphocyte',
  'stromal',
  'macrophage',
  'necrotic',
];

const RELIABILITY_LIST: ReliabilityState[] = ['reliable', 'uncertain', 'rejected'];

const RELIABILITY_COLORS: Record<ReliabilityState, number> = {
  reliable: -16419214,
  uncertain: -2525434,
  rejected: -2349530,
};

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getContour(inst: NucleusInstance, useRefined: boolean): Point2D[] {
  return useRefined && inst.refinedContour && inst.refinedContour.length >= 3
    ? inst.refinedContour
    : inst.rawContour;
}

function getBbox(pts: Point2D[]): [number, number, number, number] {
  if (pts.length === 0) return [0, 0, 1, 1];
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
  return [
    Number(minX.toFixed(1)),
    Number(minY.toFixed(1)),
    Number(Math.max(1, maxX - minX).toFixed(1)),
    Number(Math.max(1, maxY - minY).toFixed(1)),
  ];
}

function filterInstances(
  instances: NucleusInstance[],
  options: BatchExportOptions
): NucleusInstance[] {
  return instances.filter((i) => options.includeReliabilityFilter[i.reliabilityState]);
}

export function countGraphEdges(
  bundles: SlideReconciledBundle[],
  options: BatchExportOptions
): number {
  if (!options.graphmlIncludeEdges) return 0;
  const r2 = options.graphmlEdgeRadiusPx * options.graphmlEdgeRadiusPx;
  let total = 0;
  for (const b of bundles) {
    const inst = filterInstances(b.instances, options);
    for (let i = 0; i < inst.length; i++) {
      const a = inst[i].centroid;
      for (let j = i + 1; j < inst.length; j++) {
        const c = inst[j].centroid;
        const dx = a.x - c.x;
        const dy = a.y - c.y;
        if (dx * dx + dy * dy <= r2) total += 1;
      }
    }
  }
  return total;
}

/**
 * Generates a combined GeoJSON FeatureCollection covering all selected slides' reconciled instances.
 */
export function serializeBatchGeoJson(
  bundles: SlideReconciledBundle[],
  options: BatchExportOptions
): string {
  const features: Array<Record<string, unknown>> = [];
  for (const bundle of bundles) {
    const instList = filterInstances(bundle.instances, options);
    for (const inst of instList) {
      const pts = getContour(inst, options.useRefinedContours);
      if (pts.length < 3) continue;
      const ring = pts.map((p) => [Number(p.x.toFixed(2)), Number(p.y.toFixed(2))]);
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        ring.push([first[0], first[1]]);
      }

      const key = inst.globalInstanceId ?? inst.localInstanceId;
      const cellClass = inst.cellClass ?? 'unclassified';
      const properties: Record<string, unknown> = {
        objectType: 'detection',
        slideId: bundle.slide.id,
        slideName: bundle.slide.displayName,
        globalInstanceId: inst.globalInstanceId,
        localInstanceId: inst.localInstanceId,
        originTileIds: inst.originTileIds,
        crossesTileSeam: inst.crossesTileSeam,
        matchingStatus: inst.matchingStatus,
        reliabilityState: inst.reliabilityState,
        cellClass,
        isManualEdit: Boolean(inst.isManualEdit),
        areaPx: options.useRefinedContours ? (inst.refinedAreaPx ?? inst.areaPx) : inst.areaPx,
        perimeterPx: options.useRefinedContours
          ? (inst.refinedPerimeterPx ?? inst.perimeterPx)
          : inst.perimeterPx,
        circularity: inst.circularity,
        classification: {
          name: cellClass !== 'unclassified' ? cellClass : `HBX_${inst.reliabilityState}`,
          colorRGB: RELIABILITY_COLORS[inst.reliabilityState] ?? RELIABILITY_COLORS.uncertain,
        },
        name: `${bundle.slide.id}:${key}`,
      };
      if (options.includeUncertainty) {
        properties.uncertainty = {
          segmentation: inst.segmentationUncertainty,
          instance: inst.instanceUncertainty,
          association: inst.associationUncertainty,
          boundary: inst.boundaryUncertainty,
        };
      }
      features.push({
        type: 'Feature',
        id: `${bundle.slide.id}::${key}`,
        geometry: { type: 'Polygon', coordinates: [ring] },
        properties,
      });
    }
  }

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      metadata: {
        project: 'HistoBoundary-X',
        exportedAt: new Date().toISOString(),
        slideCount: bundles.length,
        instanceCount: features.length,
        contourSource: options.useRefinedContours ? 'refined_with_raw_fallback' : 'raw',
      },
      features,
    },
    null,
    2
  );
}

/**
 * Generates a standard COCO instance-segmentation JSON bundle across all selected slides.
 */
export function serializeBatchCoco(
  bundles: SlideReconciledBundle[],
  options: BatchExportOptions
): string {
  const categories =
    options.cocoTaxonomy === 'cell_class'
      ? CELL_CLASS_LIST.map((name, idx) => ({
          id: idx + 1,
          name,
          supercategory: 'nucleus',
        }))
      : RELIABILITY_LIST.map((name, idx) => ({
          id: idx + 1,
          name: `reliability_${name}`,
          supercategory: 'nucleus',
        }));

  const images: Array<Record<string, unknown>> = [];
  const annotations: Array<Record<string, unknown>> = [];
  let annId = 1;

  bundles.forEach((bundle, slideIdx) => {
    const imageId = slideIdx + 1;
    images.push({
      id: imageId,
      file_name: bundle.slide.filename || `${bundle.slide.id}.png`,
      width: bundle.slide.metadata.widthPx ?? 0,
      height: bundle.slide.metadata.heightPx ?? 0,
      slide_id: bundle.slide.id,
      display_name: bundle.slide.displayName,
      organ: bundle.slide.organ ?? null,
      microns_per_pixel: bundle.slide.metadata.micronsPerPixelX ?? null,
    });

    const instList = filterInstances(bundle.instances, options);
    for (const inst of instList) {
      const pts = getContour(inst, options.useRefinedContours);
      if (pts.length < 3) continue;
      const flatSeg: number[] = [];
      for (const p of pts) {
        flatSeg.push(Number(p.x.toFixed(1)), Number(p.y.toFixed(1)));
      }
      const bbox = getBbox(pts);
      const area = Number(
        (options.useRefinedContours ? (inst.refinedAreaPx ?? inst.areaPx) : inst.areaPx).toFixed(1)
      );

      let categoryId = 1;
      if (options.cocoTaxonomy === 'cell_class') {
        const cls = inst.cellClass ?? 'unclassified';
        categoryId = Math.max(1, CELL_CLASS_LIST.indexOf(cls) + 1);
      } else {
        categoryId = Math.max(1, RELIABILITY_LIST.indexOf(inst.reliabilityState) + 1);
      }

      const attributes: Record<string, unknown> = {
        global_instance_id: inst.globalInstanceId ?? inst.localInstanceId,
        origin_tile_ids: inst.originTileIds,
        crosses_tile_seam: inst.crossesTileSeam,
        matching_status: inst.matchingStatus,
        reliability_state: inst.reliabilityState,
        cell_class: inst.cellClass ?? 'unclassified',
        is_manual_edit: Boolean(inst.isManualEdit),
        circularity: inst.circularity,
      };
      if (options.includeUncertainty) {
        attributes.seg_uncertainty = inst.segmentationUncertainty;
        attributes.assoc_uncertainty = inst.associationUncertainty;
        attributes.boundary_uncertainty = inst.boundaryUncertainty;
      }

      annotations.push({
        id: annId++,
        image_id: imageId,
        category_id: categoryId,
        segmentation: [flatSeg],
        area,
        bbox,
        iscrowd: 0,
        attributes,
      });
    }
  });

  return JSON.stringify(
    {
      info: {
        description: 'HistoBoundary-X Reconciled Nuclei Batch Export',
        version: '1.0',
        year: new Date().getFullYear(),
        date_created: new Date().toISOString(),
        contributor: 'HistoBoundary-X Workstation',
      },
      licenses: [],
      images,
      annotations,
      categories,
    },
    null,
    2
  );
}

/**
 * Generates a standards-compliant GraphML XML cell-graph across all selected slides.
 * Nodes are reconciled nuclei; optional undirected edges link spatial neighbors within radiusPx.
 */
export function serializeBatchGraphMl(
  bundles: SlideReconciledBundle[],
  options: BatchExportOptions
): string {
  const keys: Array<{ id: string; target: 'node' | 'edge'; name: string; type: 'string' | 'double' | 'boolean' }> = [
    { id: 'd_slide', target: 'node', name: 'slide_id', type: 'string' },
    { id: 'd_label', target: 'node', name: 'instance_id', type: 'string' },
    { id: 'd_x', target: 'node', name: 'centroid_x', type: 'double' },
    { id: 'd_y', target: 'node', name: 'centroid_y', type: 'double' },
    { id: 'd_area', target: 'node', name: 'area_px', type: 'double' },
    { id: 'd_perim', target: 'node', name: 'perimeter_px', type: 'double' },
    { id: 'd_circ', target: 'node', name: 'circularity', type: 'double' },
    { id: 'd_class', target: 'node', name: 'cell_class', type: 'string' },
    { id: 'd_rel', target: 'node', name: 'reliability_state', type: 'string' },
    { id: 'd_match', target: 'node', name: 'matching_status', type: 'string' },
    { id: 'd_seam', target: 'node', name: 'crosses_tile_seam', type: 'boolean' },
    { id: 'd_tiles', target: 'node', name: 'origin_tile_ids', type: 'string' },
    { id: 'e_dist', target: 'edge', name: 'distance_px', type: 'double' },
    { id: 'e_slide', target: 'edge', name: 'slide_id', type: 'string' },
    { id: 'e_same_class', target: 'edge', name: 'same_cell_class', type: 'boolean' },
  ];

  if (options.includeUncertainty) {
    keys.push(
      { id: 'd_u_seg', target: 'node', name: 'seg_uncertainty', type: 'double' },
      { id: 'd_u_assoc', target: 'node', name: 'assoc_uncertainty', type: 'double' },
      { id: 'd_u_bnd', target: 'node', name: 'boundary_uncertainty', type: 'double' }
    );
  }

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<graphml xmlns="http://graphml.graphdrawing.org/xmlns"',
    '         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    '         xsi:schemaLocation="http://graphml.graphdrawing.org/xmlns http://graphml.graphdrawing.org/xmlns/1.0/graphml.xsd">',
  ];

  for (const k of keys) {
    lines.push(
      `  <key id="${k.id}" for="${k.target}" attr.name="${k.name}" attr.type="${k.type}" />`
    );
  }

  lines.push('  <graph id="HistoBoundaryX_NucleiGraph" edgedefault="undirected">');

  const r2 = options.graphmlEdgeRadiusPx * options.graphmlEdgeRadiusPx;
  let edgeCounter = 1;

  for (const bundle of bundles) {
    const instList = filterInstances(bundle.instances, options);
    const nodeIds: string[] = [];

    for (let i = 0; i < instList.length; i++) {
      const inst = instList[i];
      const key = inst.globalInstanceId ?? inst.localInstanceId;
      const nodeId = `${bundle.slide.id}__${key}`.replace(/[^a-zA-Z0-9_.:-]/g, '_');
      nodeIds.push(nodeId);
      const area = options.useRefinedContours ? (inst.refinedAreaPx ?? inst.areaPx) : inst.areaPx;
      const perim = options.useRefinedContours
        ? (inst.refinedPerimeterPx ?? inst.perimeterPx ?? 0)
        : (inst.perimeterPx ?? 0);

      lines.push(`    <node id="${escapeXml(nodeId)}">`);
      lines.push(`      <data key="d_slide">${escapeXml(bundle.slide.id)}</data>`);
      lines.push(`      <data key="d_label">${escapeXml(key)}</data>`);
      lines.push(`      <data key="d_x">${inst.centroid.x.toFixed(2)}</data>`);
      lines.push(`      <data key="d_y">${inst.centroid.y.toFixed(2)}</data>`);
      lines.push(`      <data key="d_area">${area.toFixed(1)}</data>`);
      lines.push(`      <data key="d_perim">${perim.toFixed(1)}</data>`);
      lines.push(`      <data key="d_circ">${(inst.circularity ?? 0).toFixed(4)}</data>`);
      lines.push(`      <data key="d_class">${escapeXml(inst.cellClass ?? 'unclassified')}</data>`);
      lines.push(`      <data key="d_rel">${escapeXml(inst.reliabilityState)}</data>`);
      lines.push(`      <data key="d_match">${escapeXml(inst.matchingStatus)}</data>`);
      lines.push(`      <data key="d_seam">${inst.crossesTileSeam ? 'true' : 'false'}</data>`);
      lines.push(`      <data key="d_tiles">${escapeXml(inst.originTileIds.join(';'))}</data>`);
      if (options.includeUncertainty) {
        lines.push(`      <data key="d_u_seg">${(inst.segmentationUncertainty ?? 0).toFixed(4)}</data>`);
        lines.push(`      <data key="d_u_assoc">${(inst.associationUncertainty ?? 0).toFixed(4)}</data>`);
        lines.push(`      <data key="d_u_bnd">${(inst.boundaryUncertainty ?? 0).toFixed(4)}</data>`);
      }
      lines.push('    </node>');
    }

    if (options.graphmlIncludeEdges) {
      for (let i = 0; i < instList.length; i++) {
        const a = instList[i];
        for (let j = i + 1; j < instList.length; j++) {
          const b = instList[j];
          const dx = a.centroid.x - b.centroid.x;
          const dy = a.centroid.y - b.centroid.y;
          const d2 = dx * dx + dy * dy;
          if (d2 <= r2) {
            const dist = Math.sqrt(d2);
            const sameClass = (a.cellClass ?? 'unclassified') === (b.cellClass ?? 'unclassified');
            lines.push(
              `    <edge id="e${edgeCounter++}" source="${escapeXml(nodeIds[i])}" target="${escapeXml(nodeIds[j])}">`
            );
            lines.push(`      <data key="e_dist">${dist.toFixed(2)}</data>`);
            lines.push(`      <data key="e_slide">${escapeXml(bundle.slide.id)}</data>`);
            lines.push(`      <data key="e_same_class">${sameClass ? 'true' : 'false'}</data>`);
            lines.push('    </edge>');
          }
        }
      }
    }
  }

  lines.push('  </graph>');
  lines.push('</graphml>');
  return lines.join('\n');
}
