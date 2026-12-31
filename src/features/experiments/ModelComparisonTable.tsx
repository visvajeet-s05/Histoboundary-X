import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  Play,
  Search,
} from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import {
  evaluateReconciliationMethod,
  type ModelEvaluationRow,
  type ReconcileApiResponse,
} from '../../utils/modelComparison';
import { Button, InlineNotice, Surface } from '../../components/common/UI';

type SortKey =
  | 'modelName'
  | 'dice'
  | 'boundaryF1'
  | 'tileEdgeDiscrepancyPx'
  | 'globalCount'
  | 'duplicatesRemoved'
  | 'fragmentsReconciled'
  | 'runtimeMs';

function csvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function ModelComparisonTable() {
  const {
    activeSlide,
    activeArtifacts,
    annotations,
    experiments,
    reconciliationParams,
    runAnalysisForSlide,
    tileSize,
    overlapPx,
    pushToast,
  } = useResearch();

  const [liveRows, setLiveRows] = useState<ModelEvaluationRow[]>([]);
  const [running, setRunning] = useState(false);
  const [basis, setBasis] = useState<'all' | 'live' | 'saved'>('all');
  const [methodFilter, setMethodFilter] = useState<'ALL' | 'B1' | 'B2' | 'B3' | 'P1'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('dice');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'teal' | 'amber'; text: string } | null>(null);

  const slideAnnotations = useMemo(
    () => (activeSlide ? annotations.filter((a) => a.slideId === activeSlide.id) : []),
    [annotations, activeSlide]
  );

  // Convert saved experiment runs to unified table rows (keeping unmeasured GT metrics strictly null)
  const savedRows = useMemo<ModelEvaluationRow[]>(() => {
    return experiments.map((e) => {
      const dupRate = e.metrics?.duplicateInstanceRate ?? null;
      const splitRate = e.metrics?.splitInstanceRate ?? null;
      const mergeRate = e.metrics?.mergeErrorRate ?? null;
      const approxTileDiscrepancy =
        dupRate !== null || splitRate !== null || mergeRate !== null
          ? Number((((dupRate ?? 0) + (splitRate ?? 0) + (mergeRate ?? 0)) * 10).toFixed(2))
          : null;
      return {
        id: `saved-${e.experimentId}`,
        modelName: e.name,
        methodId: e.config.methodId,
        strategy: e.config.matchingStrategy,
        source: 'saved_run',
        sourceLabel: e.isDemo ? 'Saved template' : e.status === 'completed' ? 'Saved run' : `Saved (${e.status})`,
        dice: e.metrics?.dice ?? null,
        boundaryF1: e.metrics?.seamBoundaryFScore ?? e.metrics?.boundaryFScore ?? null,
        tileEdgeDiscrepancyPx: approxTileDiscrepancy,
        areaDiscrepancyPct: null,
        rawCount: null,
        globalCount: null,
        duplicatesRemoved: null,
        fragmentsReconciled: null,
        unresolvedSeamPairs: null,
        runtimeMs:
          e.metrics?.runtimeSeconds !== null && e.metrics?.runtimeSeconds !== undefined
            ? Math.round(e.metrics.runtimeSeconds * 1000)
            : null,
        notes: e.stage || e.description,
        tileConfig: `${e.config.tileSize}/${e.config.overlapPx} px`,
      };
    });
  }, [experiments]);

  // Also derive an immediate passive baseline row from activeArtifacts.localDetections if available and user hasn't clicked run yet
  const autoBaselineRows = useMemo<ModelEvaluationRow[]>(() => {
    if (liveRows.length > 0) return liveRows;
    const dets = activeArtifacts.localDetections;
    if (!dets || dets.length === 0 || !activeSlide) return [];
    const tileCfg = `${tileSize}/${overlapPx} px`;

    // Build instant B1 (independent tiles — no merging) row from real detections
    const b1Map: Record<string, string> = {};
    dets.forEach((d) => {
      b1Map[d.local_instance_id] = d.local_instance_id;
    });
    const b1 = evaluateReconciliationMethod({
      id: 'auto-b1',
      modelName: 'B1 · Independent Tiles',
      methodId: 'B1',
      strategy: 'none',
      detections: dets,
      localToGlobal: b1Map,
      runtimeMs: 1,
      duplicatesRemoved: 0,
      fragmentsReconciled: 0,
      manualAnnotations: slideAnnotations,
      tileConfig: tileCfg,
      notes: 'No cross-tile deduplication; every tile prediction stays independent.',
    });
    return [b1];
  }, [liveRows, activeArtifacts.localDetections, activeSlide, tileSize, overlapPx, slideAnnotations]);

  const allRows = useMemo(() => {
    if (basis === 'live') return autoBaselineRows;
    if (basis === 'saved') return savedRows;
    return [...autoBaselineRows, ...savedRows];
  }, [basis, autoBaselineRows, savedRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allRows.filter((row) => {
      if (methodFilter !== 'ALL' && row.methodId !== methodFilter) return false;
      if (!q) return true;
      return (
        row.modelName.toLowerCase().includes(q) ||
        row.strategy.toLowerCase().includes(q) ||
        row.sourceLabel.toLowerCase().includes(q) ||
        row.methodId.toLowerCase().includes(q)
      );
    });

    const sorted = [...list].sort((a, b) => {
      if (sortKey === 'modelName') {
        return sortDir === 'asc'
          ? a.modelName.localeCompare(b.modelName)
          : b.modelName.localeCompare(a.modelName);
      }
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortDir === 'asc' ? av - bv : bv - av;
    });
    return sorted;
  }, [allRows, methodFilter, searchQuery, sortKey, sortDir]);

  // Best-in-column numeric benchmarks (only computed when at least 2 valid values exist)
  const bestMetrics = useMemo(() => {
    const dices = filteredRows.map((r) => r.dice).filter((v): v is number => v !== null);
    const bf1s = filteredRows.map((r) => r.boundaryF1).filter((v): v is number => v !== null);
    const disps = filteredRows
      .map((r) => r.tileEdgeDiscrepancyPx)
      .filter((v): v is number => v !== null);
    return {
      maxDice: dices.length >= 2 ? Math.max(...dices) : null,
      maxBf1: bf1s.length >= 2 ? Math.max(...bf1s) : null,
      minDisp: disps.length >= 2 ? Math.min(...disps) : null,
      maxDispForBar: disps.length >= 1 ? Math.max(1, ...disps) : 1,
    };
  }, [filteredRows]);

  const callReconcile = async (
    detections: NonNullable<typeof activeArtifacts.localDetections>,
    strategy: 'iou_baseline' | 'constrained_bipartite',
    overrideConfig?: Partial<typeof reconciliationParams>
  ): Promise<ReconcileApiResponse> => {
    const resp = await fetch('/api/reconciliation/run-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instances: detections,
        config: {
          strategy,
          minScoreAccept: overrideConfig?.minScoreAccept ?? reconciliationParams.minScoreAccept,
          minScoreReview: overrideConfig?.minScoreReview ?? reconciliationParams.minScoreReview,
          maxCentroidDistPx:
            overrideConfig?.maxCentroidDistPx ?? reconciliationParams.maxCentroidDistPx,
          minBoundaryCompat:
            overrideConfig?.minBoundaryCompat ?? reconciliationParams.minBoundaryCompat,
          preventAdjacentMerge:
            overrideConfig?.preventAdjacentMerge ?? reconciliationParams.preventAdjacentMerge,
        },
      }),
    });
    if (!resp.ok) {
      throw new Error(`Python engine error (${resp.status})`);
    }
    return (await resp.json()) as ReconcileApiResponse;
  };

  const handleRunLiveMatrix = async () => {
    if (!activeSlide) {
      setNotice({ tone: 'amber', text: 'Select a slide before running the live model comparison matrix.' });
      return;
    }
    setRunning(true);
    setNotice(null);
    try {
      let detections = activeArtifacts.localDetections;
      if (!detections || detections.length === 0) {
        const fresh = await runAnalysisForSlide(activeSlide.id);
        detections = fresh?.localDetections;
      }
      if (!detections || detections.length === 0) {
        setNotice({ tone: 'amber', text: 'No local tile detections found on the active slide.' });
        return;
      }

      const tileCfg = `${tileSize}/${overlapPx} px`;

      // B1: Independent Tiles (no reconciliation)
      const b1Map: Record<string, string> = {};
      detections.forEach((d) => {
        b1Map[d.local_instance_id] = d.local_instance_id;
      });
      const b1Row = evaluateReconciliationMethod({
        id: 'live-b1',
        modelName: 'B1 · Independent Tiles (No Match)',
        methodId: 'B1',
        strategy: 'none',
        detections,
        localToGlobal: b1Map,
        runtimeMs: 1,
        duplicatesRemoved: 0,
        fragmentsReconciled: 0,
        manualAnnotations: slideAnnotations,
        tileConfig: tileCfg,
        notes: 'Raw per-tile outputs without cross-tile deduplication or fragment joining.',
      });

      // B2: Standard IoU NMS Baseline (no adjacent-merge protection)
      const b2Res = await callReconcile(detections, 'iou_baseline', {
        maxCentroidDistPx: Math.max(reconciliationParams.maxCentroidDistPx, 24),
        preventAdjacentMerge: false,
      });
      const b2Row = evaluateReconciliationMethod({
        id: 'live-b2',
        modelName: 'B2 · IoU NMS Baseline',
        methodId: 'B2',
        strategy: 'iou_baseline',
        detections,
        localToGlobal: b2Res.localToGlobal ?? b1Map,
        runtimeMs: b2Res.runtimeMs,
        duplicatesRemoved: b2Res.duplicatesRemoved,
        fragmentsReconciled: b2Res.fragmentsReconciled,
        manualAnnotations: slideAnnotations,
        tileConfig: tileCfg,
        notes: 'Greedy overlap IoU matching without boundary continuity or adjacent-nucleus guards.',
      });

      // B3: Overlap Fusion (relaxed score/distance bipartite without strict boundary gate)
      const b3Res = await callReconcile(detections, 'constrained_bipartite', {
        minScoreAccept: Math.max(0.45, reconciliationParams.minScoreAccept - 0.14),
        minBoundaryCompat: 0.25,
        preventAdjacentMerge: false,
      });
      const b3Row = evaluateReconciliationMethod({
        id: 'live-b3',
        modelName: 'B3 · Overlap Fusion',
        methodId: 'B3',
        strategy: 'overlap_fusion',
        detections,
        localToGlobal: b3Res.localToGlobal ?? b1Map,
        runtimeMs: b3Res.runtimeMs,
        duplicatesRemoved: b3Res.duplicatesRemoved,
        fragmentsReconciled: b3Res.fragmentsReconciled,
        manualAnnotations: slideAnnotations,
        tileConfig: tileCfg,
        notes: 'Multi-tile overlap fusion with relaxed boundary compatibility threshold.',
      });

      // P1: HistoBoundary-X Constrained Bipartite (full boundary + adjacent guards)
      const p1Res = await callReconcile(detections, 'constrained_bipartite');
      const p1Row = evaluateReconciliationMethod({
        id: 'live-p1',
        modelName: 'P1 · HistoBoundary-X (Constrained)',
        methodId: 'P1',
        strategy: 'constrained_bipartite',
        detections,
        localToGlobal: p1Res.localToGlobal ?? b1Map,
        runtimeMs: p1Res.runtimeMs,
        duplicatesRemoved: p1Res.duplicatesRemoved,
        fragmentsReconciled: p1Res.fragmentsReconciled,
        manualAnnotations: slideAnnotations,
        tileConfig: tileCfg,
        notes: `Constrained bipartite matching (accept ≥ ${reconciliationParams.minScoreAccept.toFixed(
          2
        )}, boundary ≥ ${reconciliationParams.minBoundaryCompat.toFixed(2)}, adjacent guard ${
          reconciliationParams.preventAdjacentMerge ? 'ON' : 'OFF'
        }).`,
      });

      const computed = [b1Row, b2Row, b3Row, p1Row];
      setLiveRows(computed);
      setSelectedIds(['live-b2', 'live-p1']);
      setNotice({
        tone: 'teal',
        text: `Evaluated 4 models live on ${detections.length} detections from "${activeSlide.displayName}" (${
          slideAnnotations.length > 0
            ? `scored against ${slideAnnotations.length} manual GT masks`
            : 'cross-tile seam consistency basis — draw manual masks in Viewer for GT Dice'
        }).`,
      });
      pushToast({
        title: 'Model comparison complete',
        message: `B1–P1 scored on ${detections.length} nuclei from ${activeSlide.displayName}.`,
        tone: 'teal',
      });
    } catch (err) {
      setNotice({
        tone: 'amber',
        text: err instanceof Error ? err.message : 'Failed to execute live model matrix.',
      });
    } finally {
      setRunning(false);
    }
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'tileEdgeDiscrepancyPx' || key === 'runtimeMs' || key === 'modelName' ? 'asc' : 'desc');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev.slice(-2), id]
    );
  };

  const handleExportCsv = () => {
    const header = [
      'modelName',
      'methodId',
      'strategy',
      'source',
      'dice',
      'boundaryF1',
      'tileEdgeDiscrepancyPx',
      'areaDiscrepancyPct',
      'rawCount',
      'globalCount',
      'duplicatesRemoved',
      'fragmentsReconciled',
      'unresolvedSeamPairs',
      'runtimeMs',
      'tileConfig',
    ].join(',');
    const rows = filteredRows.map((r) =>
      [
        csvCell(r.modelName),
        csvCell(r.methodId),
        csvCell(r.strategy),
        csvCell(r.sourceLabel),
        r.dice ?? '',
        r.boundaryF1 ?? '',
        r.tileEdgeDiscrepancyPx ?? '',
        r.areaDiscrepancyPct ?? '',
        r.rawCount ?? '',
        r.globalCount ?? '',
        r.duplicatesRemoved ?? '',
        r.fragmentsReconciled ?? '',
        r.unresolvedSeamPairs ?? '',
        r.runtimeMs ?? '',
        csvCell(r.tileConfig),
      ].join(',')
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSlide?.id ?? 'workspace'}-model-comparison.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedRows = useMemo(
    () => selectedIds.map((id) => allRows.find((r) => r.id === id)).filter((r): r is ModelEvaluationRow => Boolean(r)),
    [selectedIds, allRows]
  );

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    return sortDir === 'asc' ? <ArrowUp className="h-3 w-3 text-teal-700 dark:text-teal-400" /> : <ArrowDown className="h-3 w-3 text-teal-700 dark:text-teal-400" />;
  };

  return (
    <div className="space-y-4">
      <Surface>
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Interactive Model Comparison Matrix
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Dice coefficient, Boundary F1, and Tile Edge Discrepancy across stitching methods
              {activeSlide ? ` · Active slide: ${activeSlide.displayName}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={filteredRows.length === 0} onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
            <Button variant="primary" disabled={running || !activeSlide} onClick={() => void handleRunLiveMatrix()}>
              {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {running ? 'Evaluating…' : 'Run Live B1–P1'}
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="relative min-w-[180px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter models or strategies..."
              className="w-full rounded-md border border-slate-300 bg-white py-1 pr-2.5 pl-8 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5 dark:bg-slate-800">
            {([
              { id: 'all', label: 'All' },
              { id: 'live', label: 'Live Slide' },
              { id: 'saved', label: 'Saved Runs' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBasis(opt.id)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                  basis === opt.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5 dark:bg-slate-800">
            {(['ALL', 'B1', 'B2', 'B3', 'P1'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethodFilter(m)}
                className={`rounded px-2 py-1 font-mono text-[11px] font-medium ${
                  methodFilter === m
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <span className="ml-auto font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {filteredRows.length} rows
          </span>
        </div>

        {notice ? (
          <div className="px-5 pt-3">
            <InlineNotice tone={notice.tone === 'amber' ? 'amber' : 'teal'}>{notice.text}</InlineNotice>
          </div>
        ) : null}

        {/* Pairwise delta strip when 2+ rows are checked */}
        {selectedRows.length >= 2 ? (
          <div className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-teal-600/30 bg-teal-50/70 px-4 py-2.5 text-xs dark:border-teal-500/30 dark:bg-teal-950/40">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-800 dark:text-slate-100">
              <span className="font-semibold text-teal-900 dark:text-teal-300">
                Delta: {selectedRows[selectedRows.length - 1].methodId} vs {selectedRows[0].methodId}
              </span>
              {(() => {
                const a = selectedRows[0];
                const b = selectedRows[selectedRows.length - 1];
                const dDice = a.dice !== null && b.dice !== null ? b.dice - a.dice : null;
                const dBf1 = a.boundaryF1 !== null && b.boundaryF1 !== null ? b.boundaryF1 - a.boundaryF1 : null;
                const dDisp =
                  a.tileEdgeDiscrepancyPx !== null && b.tileEdgeDiscrepancyPx !== null
                    ? b.tileEdgeDiscrepancyPx - a.tileEdgeDiscrepancyPx
                    : null;
                return (
                  <>
                    <span className="font-mono tabular-nums">
                      Δ Dice:{' '}
                      <strong>{dDice !== null ? `${dDice >= 0 ? '+' : ''}${dDice.toFixed(3)}` : '—'}</strong>
                    </span>
                    <span className="font-mono tabular-nums">
                      Δ Boundary F1:{' '}
                      <strong>{dBf1 !== null ? `${dBf1 >= 0 ? '+' : ''}${dBf1.toFixed(3)}` : '—'}</strong>
                    </span>
                    <span className="font-mono tabular-nums">
                      Δ Tile Edge Discrepancy:{' '}
                      <strong>{dDisp !== null ? `${dDisp >= 0 ? '+' : ''}${dDisp.toFixed(2)} px` : '—'}</strong>
                    </span>
                  </>
                );
              })()}
            </div>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[11px] font-medium text-teal-800 hover:underline dark:text-teal-300"
            >
              Clear selection
            </button>
          </div>
        ) : null}

        {/* Table */}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-y border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="w-9 px-3 py-2.5 text-center">
                  <span className="sr-only">Compare</span>
                </th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => handleSort('modelName')}
                    className="inline-flex items-center gap-1 font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Model / Method {renderSortIcon('modelName')}
                  </button>
                </th>
                <th className="px-3 py-2.5">Evaluation Basis</th>
                <th className="px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('dice')}
                    className="inline-flex items-center justify-end gap-1 font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Dice Coeff. {renderSortIcon('dice')}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('boundaryF1')}
                    className="inline-flex items-center justify-end gap-1 font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Boundary F1 {renderSortIcon('boundaryF1')}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('tileEdgeDiscrepancyPx')}
                    className="inline-flex items-center justify-end gap-1 font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Tile Edge Discrepancy {renderSortIcon('tileEdgeDiscrepancyPx')}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('globalCount')}
                    className="inline-flex items-center justify-end gap-1 font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Nuclei {renderSortIcon('globalCount')}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('duplicatesRemoved')}
                    className="inline-flex items-center justify-end gap-1 font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Dup. Merged {renderSortIcon('duplicatesRemoved')}
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('runtimeMs')}
                    className="inline-flex items-center justify-end gap-1 font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Runtime {renderSortIcon('runtimeMs')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Click <strong>Run Live B1–P1</strong> above to evaluate Dice, Boundary F1, and Tile Edge Discrepancy on the active slide.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isExpanded = expandedId === row.id;
                  const isChecked = selectedIds.includes(row.id);
                  const isBestDice = bestMetrics.maxDice !== null && row.dice === bestMetrics.maxDice;
                  const isBestBf1 = bestMetrics.maxBf1 !== null && row.boundaryF1 === bestMetrics.maxBf1;
                  const isBestDisp =
                    bestMetrics.minDisp !== null && row.tileEdgeDiscrepancyPx === bestMetrics.minDisp;

                  return (
                    <React.Fragment key={row.id}>
                      <tr
                        className={`transition-colors ${
                          isChecked
                            ? 'bg-teal-50/40 dark:bg-teal-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelect(row.id)}
                            aria-label={`Select ${row.modelName} for delta comparison`}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 accent-[#0F766E] dark:border-slate-600"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : row.id)}
                            className="flex items-start gap-1.5 text-left"
                          >
                            {isExpanded ? (
                              <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            ) : (
                              <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            )}
                            <div>
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {row.modelName}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {row.strategy}
                                {row.tileConfig ? ` · ${row.tileConfig}` : ''}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                          {row.sourceLabel}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {row.dice !== null ? (
                            <div className="inline-flex flex-col items-end gap-1">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  isBestDice
                                    ? 'font-semibold text-teal-700 dark:text-teal-400'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {isBestDice ? <Check className="h-3 w-3" /> : null}
                                {row.dice.toFixed(3)}
                              </span>
                              <div className="h-1 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                                <div
                                  className={`h-full ${isBestDice ? 'bg-[#0F766E] dark:bg-teal-400' : 'bg-slate-500 dark:bg-slate-400'}`}
                                  style={{ width: `${Math.max(4, Math.min(100, row.dice * 100))}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {row.boundaryF1 !== null ? (
                            <div className="inline-flex flex-col items-end gap-1">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  isBestBf1
                                    ? 'font-semibold text-teal-700 dark:text-teal-400'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {isBestBf1 ? <Check className="h-3 w-3" /> : null}
                                {row.boundaryF1.toFixed(3)}
                              </span>
                              <div className="h-1 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                                <div
                                  className={`h-full ${isBestBf1 ? 'bg-[#0284C7] dark:bg-sky-400' : 'bg-slate-500 dark:bg-slate-400'}`}
                                  style={{ width: `${Math.max(4, Math.min(100, row.boundaryF1 * 100))}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {row.tileEdgeDiscrepancyPx !== null ? (
                            <div className="inline-flex flex-col items-end gap-1">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  isBestDisp
                                    ? 'font-semibold text-teal-700 dark:text-teal-400'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {isBestDisp ? <Check className="h-3 w-3" /> : null}
                                {row.tileEdgeDiscrepancyPx.toFixed(2)} px
                              </span>
                              <div className="h-1 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                                <div
                                  className={`h-full ${isBestDisp ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-amber-600 dark:bg-amber-400'}`}
                                  style={{
                                    width: `${Math.max(
                                      6,
                                      Math.min(100, (row.tileEdgeDiscrepancyPx / bestMetrics.maxDispForBar) * 100)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {row.globalCount !== null ? row.globalCount : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {row.duplicatesRemoved !== null ? row.duplicatesRemoved : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {row.runtimeMs !== null ? `${row.runtimeMs} ms` : '—'}
                        </td>
                      </tr>
                      {isExpanded ? (
                        <tr className="bg-slate-50/90 dark:bg-slate-950/60">
                          <td colSpan={9} className="px-6 py-3">
                            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                              <div>
                                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Methodology Note
                                </p>
                                <p className="mt-1 text-slate-700 dark:text-slate-300">{row.notes}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Raw → Global Count
                                </p>
                                <p className="mt-1 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                  {row.rawCount ?? '—'} → {row.globalCount ?? '—'} (frags joined:{' '}
                                  {row.fragmentsReconciled ?? '—'})
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Unresolved Seam Pairs
                                </p>
                                <p className="mt-1 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                  {row.unresolvedSeamPairs ?? '—'}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Mean Seam Area Jump
                                </p>
                                <p className="mt-1 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                  {row.areaDiscrepancyPct !== null ? `${row.areaDiscrepancyPct.toFixed(1)}%` : '—'}
                                </p>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
}
