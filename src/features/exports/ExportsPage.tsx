import React, { useRef, useState } from 'react';
import { Check, Copy, Download, FileSpreadsheet, Layers, Package, Printer, Server, Upload } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import { getApiBaseUrl } from '../../services/apiClient';
import type { Experiment, ExportArtifact, NucleusCellClass, NucleusInstance, Point2D } from '../../types/research';
import { BatchExportDialog } from '../../components/modals/BatchExportDialog';
import {
  Button,
  InlineNotice,
  PageHeader,
  Surface,
  formatNum,
} from '../../components/common/UI';

const QUPATH_CLASS_MAP: Record<string, { name: string; colorRGB: number }> = {
  reliable: { name: 'HBX_Reliable', colorRGB: -16419214 },
  uncertain: { name: 'HBX_Uncertain', colorRGB: -2525434 },
  rejected: { name: 'HBX_Rejected', colorRGB: -2349530 },
};

interface ApiEndpointDoc {
  method: 'GET' | 'POST';
  path: string;
  description: string;
  body?: string;
}

const API_ENDPOINTS: ApiEndpointDoc[] = [
  { method: 'GET', path: '/api/health', description: 'Live server health, Python status, and version' },
  { method: 'GET', path: '/api/system/status', description: 'Storage, models, Python reconciler & SSE status' },
  { method: 'GET', path: '/api/events', description: 'Server-Sent Events (SSE) real-time state stream' },
  { method: 'GET', path: '/api/bootstrap', description: 'Hydrate slides, artifacts, experiments, reviews & jobs' },
  { method: 'GET', path: '/api/models', description: 'Configured segmentation engines and checkpoints' },
  { method: 'POST', path: '/api/slides/upload', description: 'Upload H&E PNG/JPG slide (base64 JSON, max 25 MB)' },
  {
    method: 'POST',
    path: '/api/reconciliation/run-sync',
    description: 'Run Python constrained bipartite or IoU reconciliation live',
    body: '{"instances":[],"config":{"strategy":"constrained_bipartite","minScoreAccept":0.68,"minScoreReview":0.4,"maxCentroidDistPx":32,"minBoundaryCompat":0.45,"preventAdjacentMerge":true}}',
  },
  {
    method: 'POST',
    path: '/api/boundaries/compute',
    description: 'Run Python contour displacement & continuity refinement',
    body: '{"records":[]}',
  },
  {
    method: 'POST',
    path: '/api/experiments',
    description: 'Create persisted experiment configuration',
    body: '{"name":"P1 Active Slide Benchmark","description":"Constrained bipartite","config":{"methodId":"P1","tileSize":256,"overlapPx":64,"split":"test","randomSeed":42}}',
  },
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mapGeoJsonClass(name?: string | null): NucleusCellClass {
  const n = (name ?? '').toLowerCase();
  if (n.includes('tumor') || n.includes('tumour') || n.includes('neoplastic')) return 'tumor';
  if (n.includes('lymph') || n.includes('inflammatory')) return 'lymphocyte';
  if (n.includes('stroma') || n.includes('connective') || n.includes('fibro')) return 'stromal';
  if (n.includes('macro')) return 'macrophage';
  if (n.includes('necro') || n.includes('dead')) return 'necrotic';
  return 'unclassified';
}

function computePolygonMetrics(ring: Point2D[]): {
  centroid: Point2D;
  areaPx: number;
  perimeterPx: number;
  circularity: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  let perimeter = 0;

  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a.x < minX) minX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.x > maxX) maxX = a.x;
    if (a.y > maxY) maxY = a.y;
    const cross = a.x * b.y - b.x * a.y;
    twiceArea += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }

  const area = Math.max(1, Math.abs(twiceArea) / 2);
  const perim = Math.max(1, perimeter);
  const centroid =
    Math.abs(twiceArea) > 1e-3
      ? { x: Number((cx / (3 * twiceArea)).toFixed(1)), y: Number((cy / (3 * twiceArea)).toFixed(1)) }
      : {
          x: Number(((minX + maxX) / 2).toFixed(1)),
          y: Number(((minY + maxY) / 2).toFixed(1)),
        };

  return {
    centroid,
    areaPx: Math.round(area),
    perimeterPx: Number(perim.toFixed(1)),
    circularity: Number(Math.min(1, (4 * Math.PI * area) / (perim * perim)).toFixed(3)),
  };
}

function csvCell(value: string | number | boolean | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportsPage() {
  const {
    slides,
    artifactSummaries,
    activeSlide,
    activeArtifacts,
    experiments,
    addExperiment,
    adjudications,
    tileSize,
    overlapPx,
    detectionThreshold,
    minNucleusAreaPx,
    stainNormalization,
    reconciliationParams,
    editHistoryBySlide,
    updateSlideInstances,
    exportsList,
    addExportArtifact,
    systemStatus,
  } = useResearch();

  const [tab, setTab] = useState<'exports' | 'api' | 'history'>('exports');
  const [batchExportOpen, setBatchExportOpen] = useState(false);
  const [importNotice, setImportNotice] = useState<{ tone: 'teal' | 'red'; text: string } | null>(null);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const geoJsonInputRef = useRef<HTMLInputElement | null>(null);

  const adjEntries = Object.values(adjudications);
  const curlBase = (getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000')).replace(/\/+$/, '');

  const recordArtifact = (
    artifactType: ExportArtifact['artifactType'],
    format: ExportArtifact['format'],
    sizeBytes: number,
    isDemo: boolean
  ) => {
    addExportArtifact({
      exportId: `exp-${Date.now()}`,
      experimentId: experiments[0]?.experimentId ?? null,
      slideId: activeSlide?.id ?? null,
      artifactType,
      format,
      status: 'completed',
      createdAt: new Date().toISOString(),
      fileSizeBytes: sizeBytes,
      downloadUrl: null,
      isDemo,
    });
  };

  const handleExportExperimentConfig = () => {
    const payload = JSON.stringify(
      {
        project: 'HistoBoundary-X',
        exportedAt: new Date().toISOString(),
        containsDemoFixtures: experiments.some((e) => e.isDemo),
        reconciliationParams,
        experiments,
      },
      null,
      2
    );
    triggerDownload('histoboundary-x-experiments.json', payload, 'application/json');
    recordArtifact('experiment_config', 'JSON', payload.length, experiments.some((e) => e.isDemo));
  };

  const handleExportInstancesCsv = () => {
    const header = [
      'globalInstanceId',
      'localInstanceId',
      'originTileIds',
      'centroidX',
      'centroidY',
      'areaPx',
      'refinedAreaPx',
      'cellClass',
      'isManualEdit',
      'matchingStatus',
      'reliabilityState',
      'segUncertainty',
      'assocUncertainty',
      'boundaryUncertainty',
      'adjudicationDecision',
      'adjudicationNote',
      'isDemo',
    ].join(',');
    const rows = activeArtifacts.instances.map((i) => {
      const key = i.globalInstanceId ?? i.localInstanceId;
      const adj = adjudications[key];
      return [
        csvCell(i.globalInstanceId),
        csvCell(i.localInstanceId),
        csvCell(i.originTileIds.join(';')),
        i.centroid.x,
        i.centroid.y,
        i.areaPx,
        i.refinedAreaPx ?? '',
        csvCell(i.cellClass ?? 'unclassified'),
        Boolean(i.isManualEdit),
        csvCell(i.matchingStatus),
        csvCell(i.reliabilityState),
        i.segmentationUncertainty ?? '',
        i.associationUncertainty ?? '',
        i.boundaryUncertainty ?? '',
        csvCell(adj?.decision),
        csvCell(adj?.note),
        i.isDemo,
      ].join(',');
    });
    const csv = [header, ...rows].join('\n');
    triggerDownload(`${activeSlide?.id ?? 'slide'}-instances.csv`, csv, 'text/csv;charset=utf-8');
    recordArtifact('instance_csv', 'CSV', csv.length, Boolean(activeSlide?.isDemo));
  };

  const handleExportBatchCsv = () => {
    const header = [
      'slideId',
      'displayName',
      'format',
      'widthPx',
      'heightPx',
      'tissuePct',
      'rawCount',
      'globalCount',
      'duplicatesRemoved',
      'fragmentsReconciled',
      'flaggedCount',
      'durationMs',
      'sha256',
    ].join(',');
    const rows = slides.map((s) => {
      const sum = artifactSummaries[s.id];
      const tissuePct =
        s.metadata.tissueCoverageRatio !== null ? Math.round(s.metadata.tissueCoverageRatio * 100) : '';
      const flagged = sum ? sum.flaggedCount : '';
      return [
        csvCell(s.id),
        csvCell(s.displayName),
        csvCell(s.format),
        s.metadata.widthPx ?? '',
        s.metadata.heightPx ?? '',
        tissuePct,
        sum?.rawCount ?? '',
        sum?.globalCount ?? '',
        sum?.duplicatesRemoved ?? '',
        sum?.fragmentsReconciled ?? '',
        flagged,
        sum?.durationMs ?? '',
        csvCell(s.metadata.sha256),
      ].join(',');
    });
    const csv = [header, ...rows].join('\n');
    triggerDownload('histoboundary-x-all-slides-summary.csv', csv, 'text/csv;charset=utf-8');
    recordArtifact('instance_csv', 'CSV', csv.length, false);
  };

  const handleExportRunBundle = () => {
    const bundle = JSON.stringify(
      {
        schema: 'histoboundary-x.run-bundle.v1',
        exportedAt: new Date().toISOString(),
        activeSlide: activeSlide
          ? {
              id: activeSlide.id,
              displayName: activeSlide.displayName,
              filename: activeSlide.filename,
              format: activeSlide.format,
              organ: activeSlide.organ,
              metadata: activeSlide.metadata,
            }
          : null,
        parameters: {
          tileSize,
          overlapPx,
          detectionThreshold,
          minNucleusAreaPx,
          stainNormalization,
          reconciliationParams,
        },
        summary: activeSlide ? artifactSummaries[activeSlide.id] ?? null : null,
        editHistoryBySlide,
        adjudications,
        experiments,
      },
      null,
      2
    );
    triggerDownload(
      `${activeSlide?.id ?? 'workspace'}-run-bundle.json`,
      bundle,
      'application/json'
    );
    recordArtifact('research_report_json', 'JSON', bundle.length, false);
  };

  const handleExportGeoJson = () => {
    const geojson = JSON.stringify(
      {
        type: 'FeatureCollection',
        properties: {
          project: 'HistoBoundary-X',
          slideId: activeSlide?.id ?? null,
          isDemo: Boolean(activeSlide?.isDemo),
        },
        features: activeArtifacts.instances.map((i) => {
          const ring = (i.refinedContour ?? i.rawContour).map((p) => [p.x, p.y]);
          if (ring.length > 0) ring.push(ring[0]);
          return {
            type: 'Feature',
            properties: {
              globalInstanceId: i.globalInstanceId,
              localInstanceId: i.localInstanceId,
              reliabilityState: i.reliabilityState,
              matchingStatus: i.matchingStatus,
              isDemo: i.isDemo,
            },
            geometry: { type: 'Polygon', coordinates: [ring] },
          };
        }),
      },
      null,
      2
    );
    triggerDownload(`${activeSlide?.id ?? 'slide'}-instances.geojson`, geojson, 'application/geo+json');
    recordArtifact('geojson_polygons', 'GeoJSON', geojson.length, Boolean(activeSlide?.isDemo));
  };

  const handleExportQuPathGeoJson = () => {
    const payload = JSON.stringify(
      {
        type: 'FeatureCollection',
        features: activeArtifacts.instances.map((i) => {
          const ring = (i.refinedContour ?? i.rawContour).map((p) => [p.x, p.y]);
          if (ring.length > 0) ring.push(ring[0]);
          const cls = QUPATH_CLASS_MAP[i.reliabilityState] ?? QUPATH_CLASS_MAP.uncertain;
          const key = i.globalInstanceId ?? i.localInstanceId;
          const adj = adjudications[key];
          return {
            type: 'Feature',
            id: key,
            geometry: { type: 'Polygon', coordinates: [ring] },
            properties: {
              objectType: 'detection',
              classification: {
                name: i.cellClass && i.cellClass !== 'unclassified' ? i.cellClass : cls.name,
                colorRGB: cls.colorRGB,
              },
              isLocked: false,
              measurements: [
                { name: 'Area px', value: i.refinedAreaPx ?? i.areaPx },
                { name: 'Seg U', value: i.segmentationUncertainty ?? 0 },
                { name: 'Assoc U', value: i.associationUncertainty ?? 0 },
                { name: 'Bnd U', value: i.boundaryUncertainty ?? 0 },
              ],
              cellClass: i.cellClass ?? 'unclassified',
              reliabilityState: i.reliabilityState,
              name: adj ? `${key} [${adj.decision}]` : key,
            },
          };
        }),
      },
      null,
      2
    );
    triggerDownload(`${activeSlide?.id ?? 'slide'}-qupath.geojson`, payload, 'application/geo+json');
    recordArtifact('geojson_polygons', 'GeoJSON', payload.length, Boolean(activeSlide?.isDemo));
  };

  const handleImportGeoJson = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activeSlide) return;
    setImportNotice(null);
    try {
      const parsed = JSON.parse(await file.text()) as {
        type?: string;
        features?: Array<{
          id?: string | number;
          geometry?: { type?: string; coordinates?: unknown };
          properties?: {
            classification?: { name?: string };
            cellClass?: string;
            reliabilityState?: string;
            name?: string;
          };
        }>;
      };
      if (parsed?.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) {
        setImportNotice({ tone: 'red', text: 'Invalid GeoJSON: expected a FeatureCollection.' });
        return;
      }

      const imported: NucleusInstance[] = [];
      const stamp = Date.now().toString(36);
      parsed.features.forEach((feat, idx) => {
        const geom = feat?.geometry;
        if (!geom || !geom.coordinates) return;
        let rawRing: unknown = null;
        if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
          rawRing = geom.coordinates[0];
        } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
          const firstPoly = geom.coordinates[0];
          if (Array.isArray(firstPoly)) rawRing = firstPoly[0];
        }
        if (!Array.isArray(rawRing)) return;
        const points: Point2D[] = [];
        rawRing.forEach((coord) => {
          if (Array.isArray(coord) && typeof coord[0] === 'number' && typeof coord[1] === 'number') {
            points.push({ x: Number(coord[0].toFixed(1)), y: Number(coord[1].toFixed(1)) });
          }
        });
        if (points.length >= 2) {
          const first = points[0];
          const last = points[points.length - 1];
          if (Math.hypot(first.x - last.x, first.y - last.y) < 0.01) points.pop();
        }
        if (points.length < 3) return;
        const metrics = computePolygonMetrics(points);
        const rawClass = feat.properties?.cellClass ?? feat.properties?.classification?.name ?? '';
        const reliabilityRaw = feat.properties?.reliabilityState;
        const reliabilityState: NucleusInstance['reliabilityState'] =
          reliabilityRaw === 'uncertain' || reliabilityRaw === 'rejected' ? reliabilityRaw : 'reliable';
        const gid = `G-IMP-${stamp}-${idx + 1}`;
        imported.push({
          globalInstanceId: gid,
          localInstanceId: `L-IMP-${stamp}-${idx + 1}`,
          originTileIds: ['GEOJSON'],
          slideId: activeSlide.id,
          centroid: metrics.centroid,
          rawContour: points,
          refinedContour: points,
          areaPx: metrics.areaPx,
          refinedAreaPx: metrics.areaPx,
          perimeterPx: metrics.perimeterPx,
          refinedPerimeterPx: metrics.perimeterPx,
          circularity: metrics.circularity,
          crossesTileSeam: false,
          isDuplicateFragment: false,
          matchingStatus: 'singleton',
          reliabilityState,
          segmentationUncertainty: 0.05,
          instanceUncertainty: 0.05,
          associationUncertainty: 0,
          boundaryUncertainty: 0.05,
          reconciliationHistory: [`Imported from GeoJSON (${file.name})`],
          cellClass: mapGeoJsonClass(rawClass),
          isManualEdit: true,
          isDemo: false,
        });
      });

      if (imported.length === 0) {
        setImportNotice({ tone: 'red', text: 'No valid Polygon or MultiPolygon features found in file.' });
        return;
      }

      const merged = [...activeArtifacts.instances, ...imported];
      await updateSlideInstances(
        activeSlide.id,
        merged,
        'import_geojson',
        `Imported ${imported.length} GeoJSON annotations from ${file.name}`
      );
      setImportNotice({
        tone: 'teal',
        text: `Imported ${imported.length} polygon${imported.length === 1 ? '' : 's'} into "${activeSlide.displayName}".`,
      });
    } catch (err) {
      setImportNotice({ tone: 'red', text: err instanceof Error ? err.message : 'Failed to parse GeoJSON.' });
    }
  };

  const handleExportAdjudicationsJson = () => {
    const payload = JSON.stringify(
      {
        project: 'HistoBoundary-X',
        exportedAt: new Date().toISOString(),
        recordCount: adjEntries.length,
        records: adjEntries,
      },
      null,
      2
    );
    triggerDownload('histoboundary-x-adjudications.json', payload, 'application/json');
    recordArtifact('uncertainty_records', 'JSON', payload.length, adjEntries.some((a) => a.isDemo));
  };

  const handleDownloadHtmlReport = () => {
    const instances = activeArtifacts.instances;
    const reliableCount = instances.filter((i) => i.reliabilityState === 'reliable').length;
    const uncertainCount = instances.filter((i) => i.reliabilityState === 'uncertain').length;
    const rejectedCount = instances.filter((i) => i.reliabilityState === 'rejected').length;

    const classCounts: Record<string, number> = {};
    instances.forEach((i) => {
      const cls = i.cellClass ?? 'unclassified';
      classCounts[cls] = (classCounts[cls] ?? 0) + 1;
    });
    const classRows = Object.entries(classCounts)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([cls, count]) =>
          `<tr><td>${escapeHtml(cls)}</td><td class="num">${count}</td><td class="num">${
            instances.length > 0 ? ((count / instances.length) * 100).toFixed(1) : '0.0'
          }%</td></tr>`
      )
      .join('');

    const areas = instances.map((i) => i.refinedAreaPx ?? i.areaPx);
    const maxArea = areas.length > 0 ? Math.max(...areas) : 100;
    const minArea = areas.length > 0 ? Math.min(...areas) : 0;
    const bins = 8;
    const binWidth = Math.max(1, (maxArea - minArea) / bins);
    const counts = Array.from({ length: bins }, () => 0);
    areas.forEach((a) => {
      const idx = Math.min(bins - 1, Math.floor((a - minArea) / binWidth));
      counts[idx] += 1;
    });
    const maxBin = Math.max(1, ...counts);
    const svgBars = counts
      .map((c, idx) => {
        const barH = Math.round((c / maxBin) * 90);
        const x = 18 + idx * 52;
        const y = 110 - barH;
        const label = `${Math.round(minArea + idx * binWidth)}`;
        return `<rect x="${x}" y="${y}" width="38" height="${barH}" rx="2" fill="#0F766E" /><text x="${x + 19}" y="${y - 4}" text-anchor="middle" font-size="10" fill="#334155">${c}</text><text x="${x + 19}" y="126" text-anchor="middle" font-size="9" fill="#64748b">${label}</text>`;
      })
      .join('');

    const expRows = experiments
      .map(
        (e) =>
          `<tr><td>${escapeHtml(e.name)}</td><td>${escapeHtml(e.config.split)}</td><td>${escapeHtml(e.status)}</td><td class="num">${formatNum(e.metrics?.dice)}</td><td class="num">${formatNum(e.metrics?.ajiPlus)}</td><td class="num">${formatNum(e.metrics?.panopticQuality)}</td><td class="num">${formatNum(e.metrics?.seamBoundaryFScore)}</td></tr>`
      )
      .join('');

    const thumbUrl = activeSlide?.thumbnailUrl
      ? activeSlide.thumbnailUrl.startsWith('http') || activeSlide.thumbnailUrl.startsWith('data:')
        ? activeSlide.thumbnailUrl
        : `${window.location.origin}${activeSlide.thumbnailUrl}`
      : null;

    const recon = activeArtifacts.reconciliation;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${escapeHtml(
      activeSlide?.displayName ?? 'HistoBoundary-X'
    )} — Pathology Report</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;max-width:960px;margin:32px auto;padding:0 24px;color:#0f172a;background:#fff}
      h1{font-size:22px;margin:0 0 4px}h2{font-size:14px;margin:24px 0 8px;border-bottom:1px solid #cbd5e1;padding-bottom:4px;text-transform:uppercase;letter-spacing:.04em;color:#334155}
      .meta{font-size:12px;color:#475569;margin-bottom:20px}.hero{display:flex;gap:20px;align-items:flex-start;margin-bottom:20px}
      .thumb{width:220px;height:140px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;background:#0f172a}
      .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;flex:1}
      .kpi{border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;background:#f8fafc}
      .kpi .label{font-size:10px;text-transform:uppercase;color:#64748b}.kpi .val{font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:2px}
      .grid2{display:grid;grid-template-columns:1fr 1fr;gap:20px}
      table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f8fafc;font-weight:600}.num{text-align:right;font-variant-numeric:tabular-nums}
      .print-btn{float:right;padding:6px 12px;background:#0F766E;color:#fff;border:0;border-radius:4px;font-size:12px;cursor:pointer}
      @media print{.print-btn{display:none}body{margin:12px auto}}
    </style></head><body>
      <button class="print-btn" onclick="window.print()">Print / Save PDF</button>
      <h1>HistoBoundary-X Pathology Analysis Report</h1>
      <div class="meta">Slide: <strong>${escapeHtml(activeSlide?.displayName ?? 'None')}</strong> · Generated: ${escapeHtml(
      new Date().toLocaleString()
    )} · Stain Norm: ${escapeHtml(stainNormalization)} · Tile ${tileSize}px / Overlap ${overlapPx}px / Threshold ${detectionThreshold.toFixed(
      2
    )}</div>
      <div class="hero">
        ${thumbUrl ? `<img class="thumb" src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(activeSlide?.displayName ?? 'Slide')}" />` : ''}
        <div class="kpis">
          <div class="kpi"><div class="label">Global Nuclei</div><div class="val">${instances.length}</div></div>
          <div class="kpi"><div class="label">Duplicates Merged</div><div class="val">${recon?.duplicatesRemoved ?? 0}</div></div>
          <div class="kpi"><div class="label">Fragments Joined</div><div class="val">${recon?.fragmentsReconciled ?? 0}</div></div>
          <div class="kpi"><div class="label">Reliable / Uncertain / Rej.</div><div class="val" style="font-size:15px">${reliableCount} / ${uncertainCount} / ${rejectedCount}</div></div>
          <div class="kpi"><div class="label">Slide Dimensions</div><div class="val" style="font-size:14px">${activeSlide?.metadata.widthPx ?? '—'}×${activeSlide?.metadata.heightPx ?? '—'}</div></div>
          <div class="kpi"><div class="label">Tissue Coverage</div><div class="val">${activeSlide?.metadata.tissueCoverageRatio !== null && activeSlide?.metadata.tissueCoverageRatio !== undefined ? `${Math.round(activeSlide.metadata.tissueCoverageRatio * 100)}%` : '—'}</div></div>
          <div class="kpi"><div class="label">Analysis Runtime</div><div class="val">${activeArtifacts.durationMs ?? '—'} ms</div></div>
          <div class="kpi"><div class="label">Live Engine</div><div class="val" style="font-size:14px">${systemStatus.connected ? 'Connected' : 'Offline'}</div></div>
        </div>
      </div>
      <div class="grid2">
        <div>
          <h2>Nucleus Area Distribution (px²)</h2>
          <svg viewBox="0 0 440 136" width="100%" height="136" role="img" aria-label="Nucleus area histogram">
            <line x1="12" y1="110" x2="432" y2="110" stroke="#94a3b8" stroke-width="1" />
            ${svgBars}
          </svg>
        </div>
        <div>
          <h2>Cell Class Breakdown</h2>
          <table><thead><tr><th>Class</th><th class="num">Count</th><th class="num">Share</th></tr></thead><tbody>${classRows || '<tr><td colspan="3">No instances</td></tr>'}</tbody></table>
        </div>
      </div>
      <h2>Experiment Runs</h2>
      <table><thead><tr><th>Run</th><th>Split</th><th>Status</th><th class="num">Dice</th><th class="num">AJI+</th><th class="num">PQ</th><th class="num">Seam F1</th></tr></thead><tbody>${expRows || '<tr><td colspan="7">No experiment runs recorded</td></tr>'}</tbody></table>
    </body></html>`;
    triggerDownload(`${activeSlide?.id ?? 'histoboundary-x'}-report.html`, html, 'text/html;charset=utf-8');
    recordArtifact('research_report_json', 'PDF', html.length, Boolean(activeSlide?.isDemo));
  };

  const handleDownloadScript = () => {
    const script = `python -m venv .venv\nsource .venv/bin/activate\npip install -r backend/requirements.txt\nuvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload\n`;
    triggerDownload('start-backend.sh', script, 'text/x-shellscript');
    recordArtifact('experiment_config', 'CSV', script.length, false);
  };

  const handleImportManifest = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImportNotice(null);
    try {
      const parsed = JSON.parse(await file.text()) as { experiments?: unknown };
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.experiments)
        ? parsed.experiments
        : null;
      if (!list) {
        setImportNotice({ tone: 'red', text: 'Invalid JSON manifest: expected "experiments" array.' });
        return;
      }
      const existingIds = new Set(experiments.map((e) => e.experimentId));
      let count = 0;
      for (const item of list) {
        if (
          !item ||
          typeof item !== 'object' ||
          typeof (item as Experiment).experimentId !== 'string' ||
          typeof (item as Experiment).name !== 'string' ||
          typeof (item as Experiment).config !== 'object' ||
          !(item as Experiment).config
        ) {
          setImportNotice({ tone: 'red', text: 'Each entry requires experimentId, name, and config.' });
          return;
        }
        const exp = item as Experiment;
        const safeId = existingIds.has(exp.experimentId)
          ? `${exp.experimentId}-imp-${Date.now().toString(36)}`
          : exp.experimentId;
        existingIds.add(safeId);
        addExperiment({ ...exp, experimentId: safeId, status: exp.status ?? 'queued', metrics: exp.metrics ?? null, isDemo: Boolean(exp.isDemo) });
        count += 1;
      }
      setImportNotice({ tone: 'teal', text: `Imported ${count} experiment${count === 1 ? '' : 's'} from ${file.name}.` });
    } catch (err) {
      setImportNotice({ tone: 'red', text: err instanceof Error ? err.message : 'Failed to import JSON.' });
    }
  };

  const buildCurl = (ep: ApiEndpointDoc): string => {
    const url = `${curlBase}${ep.path.replace('{jobId}', 'job-example')}`;
    if (ep.path === '/api/slides/upload') {
      return `curl -X POST "${url}" -H "Content-Type: application/json" -d '{"filename":"roi.png","contentType":"image/png","dataBase64":"<BASE64_DATA>"}'`;
    }
    if (ep.method === 'POST' && ep.body) {
      return `curl -X POST "${url}" -H "Content-Type: application/json" -d '${ep.body}'`;
    }
    return `curl "${url}"`;
  };

  const handleCopyCurl = async (ep: ApiEndpointDoc) => {
    try {
      await navigator.clipboard.writeText(buildCurl(ep));
      setCopiedPath(ep.path);
      window.setTimeout(() => setCopiedPath((prev) => (prev === ep.path ? null : prev)), 1500);
    } catch {
      setCopiedPath(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1460px] space-y-5">
      <PageHeader
        title="Exports & API"
        description={`${activeArtifacts.instances.length} instances · ${adjEntries.length} adjudications · ${curlBase}`}
        actions={
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              {([
                { id: 'exports', label: 'Exports' },
                { id: 'api', label: 'API Contract' },
                { id: 'history', label: `History (${exportsList.length})` },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`rounded px-3 py-1 text-xs font-medium whitespace-nowrap ${
                    tab === t.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <Button variant="secondary" onClick={() => setBatchExportOpen(true)}>
              <Layers className="h-3.5 w-3.5" />
              Batch Export
            </Button>
            <Button variant="primary" onClick={handleDownloadHtmlReport}>
              <Printer className="h-3.5 w-3.5" />
              Report HTML
            </Button>
          </div>
        }
      />

      {importNotice ? (
        <InlineNotice tone={importNotice.tone === 'red' ? 'red' : 'teal'}>{importNotice.text}</InlineNotice>
      ) : null}

      {tab === 'exports' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Surface className="flex flex-col justify-between border-teal-600/35 bg-teal-50/40 p-5 dark:border-teal-500/35 dark:bg-teal-950/25">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Multi-Format Batch Export
              </h2>
              <p className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                GeoJSON · COCO · GraphML ({slides.length} slides)
              </p>
            </div>
            <div className="mt-4">
              <Button variant="primary" onClick={() => setBatchExportOpen(true)}>
                <Layers className="h-3.5 w-3.5" />
                Configure &amp; Export
              </Button>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Experiment Manifest</h2>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">JSON · {experiments.length} runs</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="primary" onClick={handleExportExperimentConfig}>
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportManifest(e)}
                className="hidden"
              />
              <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" />
                Import
              </Button>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Nucleus Instances</h2>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">CSV · {activeArtifacts.instances.length} rows</p>
            </div>
            <div className="mt-4">
              <Button
                variant="secondary"
                disabled={activeArtifacts.instances.length === 0}
                onClick={handleExportInstancesCsv}
              >
                <Download className="h-3.5 w-3.5" />
                Download CSV
              </Button>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Polygon Annotations (Round-Trip)</h2>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">GeoJSON · Standard / QuPath</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={activeArtifacts.instances.length === 0}
                onClick={handleExportGeoJson}
              >
                <Download className="h-3.5 w-3.5" />
                Standard
              </Button>
              <Button
                variant="secondary"
                disabled={activeArtifacts.instances.length === 0}
                onClick={handleExportQuPathGeoJson}
              >
                <Download className="h-3.5 w-3.5" />
                QuPath
              </Button>
              <input
                ref={geoJsonInputRef}
                type="file"
                accept=".geojson,.json,application/geo+json,application/json"
                onChange={(e) => void handleImportGeoJson(e)}
                className="hidden"
              />
              <Button
                variant="primary"
                disabled={!activeSlide}
                onClick={() => geoJsonInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Import QuPath
              </Button>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">All-Slides Batch Summary</h2>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">CSV · {slides.length} slides</p>
            </div>
            <div className="mt-4">
              <Button
                variant="secondary"
                disabled={slides.length === 0}
                onClick={handleExportBatchCsv}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Export All CSV
              </Button>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Reproducible Run Bundle</h2>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">JSON · Params + History + SHA-256</p>
            </div>
            <div className="mt-4">
              <Button variant="secondary" onClick={handleExportRunBundle}>
                <Package className="h-3.5 w-3.5" />
                Download Bundle
              </Button>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Adjudication Log</h2>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">JSON · {adjEntries.length} decisions</p>
            </div>
            <div className="mt-4">
              <Button
                variant="secondary"
                disabled={adjEntries.length === 0}
                onClick={handleExportAdjudicationsJson}
              >
                <Download className="h-3.5 w-3.5" />
                Download Log
              </Button>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Optional GPU Server Script</h2>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">Shell · /backend/main.py</p>
            </div>
            <div className="mt-4">
              <Button variant="secondary" onClick={handleDownloadScript}>
                <Server className="h-3.5 w-3.5" />
                Download .sh
              </Button>
            </div>
          </Surface>
        </div>
      ) : null}

      {tab === 'api' ? (
        <Surface>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <th className="px-5 py-2.5">Method</th>
                  <th className="px-3 py-2.5">Endpoint</th>
                  <th className="px-3 py-2.5">Description</th>
                  <th className="px-5 py-2.5 text-right">curl</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {API_ENDPOINTS.map((ep) => (
                  <tr key={`${ep.method}-${ep.path}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-5 py-2.5 font-mono font-semibold text-teal-800 dark:text-teal-400">{ep.method}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-900 dark:text-slate-100">{ep.path}</td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">{ep.description}</td>
                    <td className="px-5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void handleCopyCurl(ep)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        {copiedPath === ep.path ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy curl
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      ) : null}

      {tab === 'history' ? (
        <Surface>
          {exportsList.length === 0 ? (
            <p className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No exports generated in this session.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-5 py-2.5">ID</th>
                    <th className="px-3 py-2.5">Artifact</th>
                    <th className="px-3 py-2.5">Format</th>
                    <th className="px-3 py-2.5 text-right">Bytes</th>
                    <th className="px-3 py-2.5">Source</th>
                    <th className="px-5 py-2.5">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                  {exportsList.map((item) => (
                    <tr key={item.exportId}>
                      <td className="px-5 py-2.5 text-slate-800 dark:text-slate-200">{item.exportId}</td>
                      <td className="px-3 py-2.5 font-sans text-slate-800 dark:text-slate-200">{item.artifactType}</td>
                      <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">{item.format}</td>
                      <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-300">{item.fileSizeBytes ?? '—'}</td>
                      <td className="px-3 py-2.5 font-sans text-slate-600 dark:text-slate-400">
                        {item.isDemo ? 'Template' : 'Live'}
                      </td>
                      <td className="px-5 py-2.5 text-slate-500 dark:text-slate-400">
                        {new Date(item.createdAt).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      ) : null}

      <BatchExportDialog open={batchExportOpen} onClose={() => setBatchExportOpen(false)} />
    </div>
  );
}
