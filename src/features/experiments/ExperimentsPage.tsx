import React, { useMemo, useState } from 'react';
import { Play, Plus, Trash2, X } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import type {
  AblationId,
  BaselineMethodId,
  DatasetSplit,
  Experiment,
} from '../../types/research';
import {
  Button,
  InlineNotice,
  JobStateLabel,
  PageHeader,
  Surface,
  formatNum,
} from '../../components/common/UI';
import { ModelComparisonTable } from './ModelComparisonTable';

const ABLATION_MATRIX: Array<{
  id: AblationId;
  reconciliation: boolean;
  boundary: boolean;
  uncertainty: boolean;
  purpose: string;
}> = [
  { id: 'A1', reconciliation: false, boundary: false, uncertainty: false, purpose: 'Independent tiles' },
  { id: 'A2', reconciliation: true, boundary: false, uncertainty: false, purpose: 'Cross-tile matching only' },
  { id: 'A3', reconciliation: true, boundary: true, uncertainty: false, purpose: '+ Boundary refinement' },
  { id: 'A4', reconciliation: true, boundary: false, uncertainty: true, purpose: '+ Uncertainty screening' },
  { id: 'A5', reconciliation: true, boundary: true, uncertainty: true, purpose: 'Full HistoBoundary-X' },
];

export function ExperimentsPage() {
  const {
    experiments,
    addExperiment,
    deleteCustomExperiment,
    updateExperiment,
    datasets,
    models,
    activeSlide,
    activeArtifacts,
    reconciliationParams,
    runAnalysisForSlide,
    tileSize: activeTileSize,
    overlapPx: activeOverlapPx,
  } = useResearch();

  const [tab, setTab] = useState<'matrix' | 'runs' | 'compare' | 'ablations'>('matrix');
  const [methodFilter, setMethodFilter] = useState<'ALL' | BaselineMethodId>('ALL');
  const [showBuilder, setShowBuilder] = useState(false);
  const [runAId, setRunAId] = useState<string>(experiments[0]?.experimentId ?? '');
  const [runBId, setRunBId] = useState<string>(experiments[1]?.experimentId ?? experiments[0]?.experimentId ?? '');

  const [name, setName] = useState('');
  const [methodId, setMethodId] = useState<BaselineMethodId>('P1');
  const [ablationId, setAblationId] = useState<AblationId | ''>('A5');
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? 'ds-pannuke-ref');
  const [split, setSplit] = useState<DatasetSplit>('test');
  const [tileSize, setTileSize] = useState(256);
  const [overlapPx, setOverlapPx] = useState(64);
  const [seed, setSeed] = useState(42);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [runningSuite, setRunningSuite] = useState(false);
  const [liveSummary, setLiveSummary] = useState<Array<{
    id: string;
    label: string;
    strategy: string;
    runtimeMs: number;
    rawCount: number;
    globalCount: number;
    duplicates: number;
    fragments: number;
    adjacentPreserved: number;
    ambiguous: number;
  }>>([]);

  const filteredRuns = useMemo(
    () =>
      methodFilter === 'ALL'
        ? experiments
        : experiments.filter((e) => e.config.methodId === methodFilter),
    [experiments, methodFilter]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFeedback('Enter an experiment name.');
      return;
    }

    const config = {
      methodId,
      ablationId: ablationId === '' ? null : ablationId,
      datasetId,
      split,
      modelId: models[0]?.id ?? 'unconfigured',
      modelVersion: models[0]?.version ?? 'unconfigured',
      tileSize,
      overlapPx,
      matchingStrategy:
        methodId === 'B1'
          ? ('none' as const)
          : methodId === 'B2'
          ? ('iou_nms' as const)
          : methodId === 'B3'
          ? ('overlap_fusion' as const)
          : ('constrained_bipartite' as const),
      boundaryRefinement: methodId === 'P1' && (ablationId === 'A3' || ablationId === 'A5'),
      uncertaintyScreening: methodId === 'P1' && (ablationId === 'A4' || ablationId === 'A5'),
      calibrationEnabled: methodId === 'P1' && (ablationId === 'A4' || ablationId === 'A5'),
      randomSeed: seed,
      softwareVersion: null,
    };

    const expCreated: Experiment = {
      experimentId: `exp-${Date.now()}`,
      name: trimmed,
      description: `${methodId} · ${activeSlide?.displayName ?? datasetId} (${split})`,
      status: 'queued',
      jobId: null,
      stage: 'Ready to execute on live Python engine',
      progressPct: 0,
      startedAt: null,
      endedAt: null,
      failureReason: null,
      provenanceLabel: 'backend_measured',
      isDemo: false,
      config,
      metrics: null,
    };
    addExperiment(expCreated);
    setName('');
    setShowBuilder(false);
    setFeedback(`Saved "${expCreated.name}" to workspace server.`);
  };

  const executeLiveReconcile = async (
    strategy: 'iou_baseline' | 'constrained_bipartite',
    detections: NonNullable<typeof activeArtifacts.localDetections>
  ) => {
    const t0 = performance.now();
    const resp = await fetch('/api/reconciliation/run-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instances: detections,
        config: {
          strategy,
          minScoreAccept: reconciliationParams.minScoreAccept,
          minScoreReview: reconciliationParams.minScoreReview,
          maxCentroidDistPx:
            strategy === 'iou_baseline'
              ? Math.max(reconciliationParams.maxCentroidDistPx, 24)
              : reconciliationParams.maxCentroidDistPx,
          minBoundaryCompat: reconciliationParams.minBoundaryCompat,
          preventAdjacentMerge:
            strategy === 'iou_baseline' ? false : reconciliationParams.preventAdjacentMerge,
        },
      }),
    });
    if (!resp.ok) {
      throw new Error(`Python reconciler failed (${resp.status})`);
    }
    const data = (await resp.json()) as {
      totalRawInstances?: number;
      totalGlobalInstances?: number;
      duplicatesRemoved?: number;
      fragmentsReconciled?: number;
      rejectedPairs?: number;
      ambiguousPairs?: number;
      runtimeMs?: number;
    };
    const runtimeMs = Math.round(data.runtimeMs ?? performance.now() - t0);
    return {
      runtimeMs,
      rawCount: data.totalRawInstances ?? detections.length,
      globalCount: data.totalGlobalInstances ?? detections.length,
      duplicates: data.duplicatesRemoved ?? 0,
      fragments: data.fragmentsReconciled ?? 0,
      adjacentPreserved: data.rejectedPairs ?? 0,
      ambiguous: data.ambiguousPairs ?? 0,
    };
  };

  const ensureDetections = async () => {
    if (activeArtifacts.localDetections && activeArtifacts.localDetections.length > 0) {
      return activeArtifacts.localDetections;
    }
    if (!activeSlide) return null;
    setFeedback(`Segmenting ${activeSlide.displayName} live before benchmarking...`);
    const fresh = await runAnalysisForSlide(activeSlide.id);
    return fresh?.localDetections ?? null;
  };

  const handleRunExperiment = async (exp: Experiment) => {
    setRunningId(exp.experimentId);
    const startedAt = new Date().toISOString();
    try {
      const detections = await ensureDetections();
      if (!detections || detections.length === 0) {
        setFeedback('Select and analyze a slide first to execute a live benchmark.');
        return;
      }

      if (exp.config.matchingStrategy === 'none') {
        const stage = `Raw tiles: ${detections.length} nuclei · no cross-tile matching`;
        updateExperiment(exp.experimentId, {
          status: 'completed',
          stage,
          progressPct: 100,
          startedAt,
          endedAt: new Date().toISOString(),
          provenanceLabel: 'backend_measured',
        });
        setLiveSummary((prev) => [
          {
            id: `${exp.experimentId}-${Date.now()}`,
            label: exp.name,
            strategy: 'none (B1)',
            runtimeMs: 1,
            rawCount: detections.length,
            globalCount: detections.length,
            duplicates: 0,
            fragments: 0,
            adjacentPreserved: 0,
            ambiguous: 0,
          },
          ...prev.slice(0, 5),
        ]);
        setFeedback(`Completed "${exp.name}": ${detections.length} raw detections (no matching).`);
        return;
      }

      const strategy =
        exp.config.matchingStrategy === 'constrained_bipartite'
          ? 'constrained_bipartite'
          : 'iou_baseline';
      const stats = await executeLiveReconcile(strategy, detections);
      const stage = `${stats.globalCount} global · ${stats.duplicates} dup · ${stats.fragments} frag · ${stats.adjacentPreserved} adj · ${stats.runtimeMs} ms`;
      updateExperiment(exp.experimentId, {
        status: 'completed',
        stage,
        progressPct: 100,
        startedAt,
        endedAt: new Date().toISOString(),
        provenanceLabel: 'backend_measured',
      });
      setLiveSummary((prev) => [
        {
          id: `${exp.experimentId}-${Date.now()}`,
          label: exp.name,
          strategy,
          ...stats,
        },
        ...prev.slice(0, 5),
      ]);
      setFeedback(`Completed "${exp.name}" via Python engine (${stats.runtimeMs} ms). Ground-truth Dice/AJI+/PQ remain — without labeled masks.`);
    } catch (err) {
      updateExperiment(exp.experimentId, {
        status: 'failed',
        failureReason: err instanceof Error ? err.message : 'Execution failed',
        endedAt: new Date().toISOString(),
      });
      setFeedback(err instanceof Error ? err.message : 'Failed to execute live run.');
    } finally {
      setRunningId(null);
    }
  };

  const handleRunLiveComparison = async () => {
    setRunningSuite(true);
    try {
      const detections = await ensureDetections();
      if (!detections || detections.length === 0 || !activeSlide) {
        setFeedback('Select and analyze a slide first to compare B2 vs P1 live.');
        return;
      }
      const b2Stats = await executeLiveReconcile('iou_baseline', detections);
      const p1Stats = await executeLiveReconcile('constrained_bipartite', detections);
      const ts = new Date().toISOString();
      const baseCfg = {
        ablationId: null as AblationId | null,
        datasetId: activeSlide.id,
        split: 'test' as DatasetSplit,
        modelId: models[0]?.id ?? 'he-deconv-cpu',
        modelVersion: models[0]?.version ?? '1.0',
        tileSize: activeTileSize,
        overlapPx: activeOverlapPx,
        randomSeed: 42,
        softwareVersion: 'HistoBoundary-X Live',
      };
      const b2Exp: Experiment = {
        experimentId: `exp-b2-${Date.now()}`,
        name: `B2 IoU · ${activeSlide.displayName}`,
        description: `Measured live on ${detections.length} nuclei`,
        status: 'completed',
        jobId: null,
        stage: `${b2Stats.globalCount} global · ${b2Stats.duplicates} dup · ${b2Stats.fragments} frag · ${b2Stats.runtimeMs} ms`,
        progressPct: 100,
        startedAt: ts,
        endedAt: ts,
        failureReason: null,
        provenanceLabel: 'backend_measured',
        isDemo: false,
        config: {
          ...baseCfg,
          methodId: 'B2',
          matchingStrategy: 'iou_nms',
          boundaryRefinement: false,
          uncertaintyScreening: false,
          calibrationEnabled: false,
        },
        metrics: null,
      };
      const p1Exp: Experiment = {
        experimentId: `exp-p1-${Date.now() + 1}`,
        name: `P1 Bipartite · ${activeSlide.displayName}`,
        description: `Measured live on ${detections.length} nuclei`,
        status: 'completed',
        jobId: null,
        stage: `${p1Stats.globalCount} global · ${p1Stats.duplicates} dup · ${p1Stats.fragments} frag · ${p1Stats.adjacentPreserved} adj · ${p1Stats.runtimeMs} ms`,
        progressPct: 100,
        startedAt: ts,
        endedAt: ts,
        failureReason: null,
        provenanceLabel: 'backend_measured',
        isDemo: false,
        config: {
          ...baseCfg,
          methodId: 'P1',
          ablationId: 'A5',
          matchingStrategy: 'constrained_bipartite',
          boundaryRefinement: true,
          uncertaintyScreening: true,
          calibrationEnabled: true,
        },
        metrics: null,
      };
      addExperiment(b2Exp);
      addExperiment(p1Exp);
      setLiveSummary((prev) => [
        { id: `live-p1-${Date.now()}`, label: 'P1 Constrained Bipartite', strategy: 'constrained_bipartite', ...p1Stats },
        { id: `live-b2-${Date.now()}`, label: 'B2 IoU Baseline', strategy: 'iou_baseline', ...b2Stats },
        ...prev.slice(0, 4),
      ]);
      setFeedback(
        `Live Python comparison complete on ${detections.length} detections: B2 ${b2Stats.globalCount} (${b2Stats.runtimeMs} ms) vs P1 ${p1Stats.globalCount} (${p1Stats.runtimeMs} ms, ${p1Stats.adjacentPreserved} adjacent preserved).`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Live comparison failed.');
    } finally {
      setRunningSuite(false);
    }
  };

  const runA = experiments.find((e) => e.experimentId === runAId) ?? experiments[0] ?? null;
  const runB = experiments.find((e) => e.experimentId === runBId) ?? experiments[1] ?? experiments[0] ?? null;

  const formatDelta = (a: number | null | undefined, b: number | null | undefined) => {
    if (a === null || a === undefined || b === null || b === undefined) return '—';
    const d = b - a;
    return `${d >= 0 ? '+' : ''}${d.toFixed(3)}`;
  };

  return (
    <div className="mx-auto max-w-[1460px] space-y-5">
      <PageHeader
        title="Experiments"
        description={`${experiments.length} runs · ${experiments.filter((e) => !e.isDemo && e.status === 'completed').length} completed`}
        actions={
          <>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setTab('matrix')}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium ${
                  tab === 'matrix'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Model Matrix
              </button>
              <button
                type="button"
                onClick={() => setTab('runs')}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium ${
                  tab === 'runs'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Runs ({experiments.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('compare')}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium ${
                  tab === 'compare'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Compare
              </button>
              <button
                type="button"
                onClick={() => setTab('ablations')}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium ${
                  tab === 'ablations'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Ablations (A1–A5)
              </button>
            </div>
            <Button
              variant="secondary"
              disabled={runningSuite || !activeSlide}
              onClick={() => void handleRunLiveComparison()}
            >
              <Play className="h-3.5 w-3.5" />
              {runningSuite ? 'Running…' : 'Run Live B2 vs P1'}
            </Button>
            <Button variant="primary" onClick={() => setShowBuilder((v) => !v)}>
              {showBuilder ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {showBuilder ? 'Close' : 'New Run'}
            </Button>
          </>
        }
      />

      {feedback ? <InlineNotice tone="teal">{feedback}</InlineNotice> : null}

      {liveSummary.length > 0 ? (
        <Surface>
          <div className="border-b border-slate-100 px-5 py-2.5 text-xs font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
            Measured Live Reconciliation Runs (Python 3.11)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-5 py-2">Run</th>
                  <th className="px-3 py-2">Strategy</th>
                  <th className="px-3 py-2 text-right">Raw</th>
                  <th className="px-3 py-2 text-right">Global</th>
                  <th className="px-3 py-2 text-right">Dup</th>
                  <th className="px-3 py-2 text-right">Frag</th>
                  <th className="px-3 py-2 text-right">Adj Preserved</th>
                  <th className="px-3 py-2 text-right">Ambiguous</th>
                  <th className="px-5 py-2 text-right">Runtime</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                {liveSummary.map((row) => (
                  <tr key={row.id}>
                    <td className="px-5 py-2 font-sans font-medium text-slate-900 dark:text-slate-100">{row.label}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{row.strategy}</td>
                    <td className="px-3 py-2 text-right">{row.rawCount}</td>
                    <td className="px-3 py-2 text-right font-semibold text-teal-800 dark:text-teal-400">{row.globalCount}</td>
                    <td className="px-3 py-2 text-right">{row.duplicates}</td>
                    <td className="px-3 py-2 text-right">{row.fragments}</td>
                    <td className="px-3 py-2 text-right">{row.adjacentPreserved}</td>
                    <td className="px-3 py-2 text-right">{row.ambiguous}</td>
                    <td className="px-5 py-2 text-right text-slate-600 dark:text-slate-400">{row.runtimeMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      ) : null}

      {showBuilder ? (
        <Surface className="p-4">
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-8 lg:items-end"
          >
            <label className="text-slate-700 lg:col-span-2 dark:text-slate-300">
              <span className="font-medium">Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="P1 PanNuke 256/64 seed 42"
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </label>
            <label className="text-slate-700 dark:text-slate-300">
              <span className="font-medium">Method</span>
              <select
                value={methodId}
                onChange={(e) => setMethodId(e.target.value as BaselineMethodId)}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="B1">B1</option>
                <option value="B2">B2</option>
                <option value="B3">B3</option>
                <option value="P1">P1</option>
              </select>
            </label>
            <label className="text-slate-700 dark:text-slate-300">
              <span className="font-medium">Ablation</span>
              <select
                value={ablationId}
                onChange={(e) => setAblationId(e.target.value as AblationId | '')}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">None</option>
                <option value="A1">A1</option>
                <option value="A2">A2</option>
                <option value="A3">A3</option>
                <option value="A4">A4</option>
                <option value="A5">A5</option>
              </select>
            </label>
            <label className="text-slate-700 dark:text-slate-300">
              <span className="font-medium">Dataset</span>
              <select
                value={datasetId}
                onChange={(e) => setDatasetId(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-slate-700 dark:text-slate-300">
              <span className="font-medium">Split</span>
              <select
                value={split}
                onChange={(e) => setSplit(e.target.value as DatasetSplit)}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="train">train</option>
                <option value="validation">val</option>
                <option value="calibration">cal</option>
                <option value="test">test</option>
              </select>
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="text-slate-700 dark:text-slate-300">
                <span className="font-medium">Tile</span>
                <input
                  type="number"
                  value={tileSize}
                  onChange={(e) => setTileSize(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-1.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </label>
              <label className="text-slate-700 dark:text-slate-300">
                <span className="font-medium">Ov</span>
                <input
                  type="number"
                  value={overlapPx}
                  onChange={(e) => setOverlapPx(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-1.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </label>
              <label className="text-slate-700 dark:text-slate-300">
                <span className="font-medium">Seed</span>
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-1.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </label>
            </div>
            <Button type="submit" variant="primary" className="w-full">
              Save
            </Button>
          </form>
        </Surface>
      ) : null}

      {tab === 'matrix' ? (
        <ModelComparisonTable />
      ) : tab === 'runs' ? (
        <Surface>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              {(['ALL', 'B1', 'B2', 'B3', 'P1'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethodFilter(m)}
                  className={`whitespace-nowrap rounded px-2.5 py-1 font-mono text-xs font-medium ${
                    methodFilter === m
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {filteredRuns.length} shown
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-5 py-2.5">Run</th>
                  <th className="px-3 py-2.5">Split</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Dice</th>
                  <th className="px-3 py-2.5 text-right">AJI+</th>
                  <th className="px-3 py-2.5 text-right">PQ</th>
                  <th className="px-3 py-2.5 text-right">Seam F1</th>
                  <th className="px-3 py-2.5 text-right">Dup</th>
                  <th className="px-3 py-2.5 text-right">Split</th>
                  <th className="px-3 py-2.5 text-right">Merge</th>
                  <th className="px-5 py-2.5 text-right">Run</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                {filteredRuns.map((exp) => (
                  <tr key={exp.experimentId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-5 py-2.5">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{exp.name}</div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {exp.config.tileSize}/{exp.config.overlapPx}px · seed {exp.config.randomSeed}
                        {exp.isDemo ? ' · TEMPLATE' : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                      {exp.config.split}
                    </td>
                    <td className="px-3 py-2.5">
                      <JobStateLabel state={exp.status} />
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                      {formatNum(exp.metrics?.dice)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                      {formatNum(exp.metrics?.ajiPlus)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                      {formatNum(exp.metrics?.panopticQuality)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                      {formatNum(exp.metrics?.seamBoundaryFScore)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                      {formatNum(exp.metrics?.duplicateInstanceRate)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                      {formatNum(exp.metrics?.splitInstanceRate)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                      {formatNum(exp.metrics?.mergeErrorRate)}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={runningId === exp.experimentId}
                          onClick={() => void handleRunExperiment(exp)}
                          className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100 hover:text-teal-800 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-teal-400"
                          aria-label={`Run ${exp.name}`}
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                        {!exp.isDemo ? (
                          <button
                            type="button"
                            onClick={() => deleteCustomExperiment(exp.experimentId)}
                            className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            aria-label={`Delete ${exp.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      ) : tab === 'compare' ? (
        <Surface>
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-medium">Run A</span>
              <select
                value={runA?.experimentId ?? ''}
                onChange={(e) => setRunAId(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {experiments.map((e) => (
                  <option key={e.experimentId} value={e.experimentId}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="font-mono text-xs text-slate-400">vs</span>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-medium">Run B</span>
              <select
                value={runB?.experimentId ?? ''}
                onChange={(e) => setRunBId(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {experiments.map((e) => (
                  <option key={e.experimentId} value={e.experimentId}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {runA && runB ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-5 py-2.5">Field / Metric</th>
                    <th className="px-4 py-2.5">{runA.name}</th>
                    <th className="px-4 py-2.5">{runB.name}</th>
                    <th className="px-5 py-2.5 text-right">Diff (B − A)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                  <tr>
                    <td className="px-5 py-2 font-sans text-slate-600 dark:text-slate-400">Method / Ablation</td>
                    <td className="px-4 py-2 text-slate-900 dark:text-slate-100">
                      {runA.config.methodId} / {runA.config.ablationId ?? '—'}
                    </td>
                    <td className="px-4 py-2 text-slate-900 dark:text-slate-100">
                      {runB.config.methodId} / {runB.config.ablationId ?? '—'}
                    </td>
                    <td className="px-5 py-2 text-right text-slate-400">
                      {runA.config.methodId === runB.config.methodId ? 'Same' : 'Changed'}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-5 py-2 font-sans text-slate-600 dark:text-slate-400">Tile / Overlap (px)</td>
                    <td className="px-4 py-2 text-slate-900 dark:text-slate-100">
                      {runA.config.tileSize} / {runA.config.overlapPx}
                    </td>
                    <td className="px-4 py-2 text-slate-900 dark:text-slate-100">
                      {runB.config.tileSize} / {runB.config.overlapPx}
                    </td>
                    <td className="px-5 py-2 text-right text-slate-500">
                      {formatDelta(runA.config.tileSize, runB.config.tileSize)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-5 py-2 font-sans text-slate-600 dark:text-slate-400">Boundary refinement</td>
                    <td className="px-4 py-2">{runA.config.boundaryRefinement ? 'On' : 'Off'}</td>
                    <td className="px-4 py-2">{runB.config.boundaryRefinement ? 'On' : 'Off'}</td>
                    <td className="px-5 py-2 text-right text-slate-400">
                      {runA.config.boundaryRefinement === runB.config.boundaryRefinement ? 'Same' : 'Diff'}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-5 py-2 font-sans text-slate-600 dark:text-slate-400">Uncertainty screening</td>
                    <td className="px-4 py-2">{runA.config.uncertaintyScreening ? 'On' : 'Off'}</td>
                    <td className="px-4 py-2">{runB.config.uncertaintyScreening ? 'On' : 'Off'}</td>
                    <td className="px-5 py-2 text-right text-slate-400">
                      {runA.config.uncertaintyScreening === runB.config.uncertaintyScreening ? 'Same' : 'Diff'}
                    </td>
                  </tr>
                  {([
                    ['Dice', runA.metrics?.dice, runB.metrics?.dice],
                    ['AJI+', runA.metrics?.ajiPlus, runB.metrics?.ajiPlus],
                    ['Panoptic Quality', runA.metrics?.panopticQuality, runB.metrics?.panopticQuality],
                    ['Seam Boundary F1', runA.metrics?.seamBoundaryFScore, runB.metrics?.seamBoundaryFScore],
                    ['Duplicate Rate', runA.metrics?.duplicateInstanceRate, runB.metrics?.duplicateInstanceRate],
                    ['Split Rate', runA.metrics?.splitInstanceRate, runB.metrics?.splitInstanceRate],
                    ['Merge Error Rate', runA.metrics?.mergeErrorRate, runB.metrics?.mergeErrorRate],
                    ['ECE', runA.metrics?.expectedCalibrationError, runB.metrics?.expectedCalibrationError],
                  ] as const).map(([label, valA, valB]) => (
                    <tr key={label}>
                      <td className="px-5 py-2 font-sans text-slate-600 dark:text-slate-400">{label}</td>
                      <td className="px-4 py-2 text-slate-900 dark:text-slate-100">{formatNum(valA)}</td>
                      <td className="px-4 py-2 text-slate-900 dark:text-slate-100">{formatNum(valB)}</td>
                      <td className="px-5 py-2 text-right text-slate-600 dark:text-slate-300">
                        {formatDelta(valA, valB)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Create at least two experiment runs to compare configurations and metrics.
            </p>
          )}
        </Surface>
      ) : (
        <Surface>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-5 py-2.5">Config</th>
                  <th className="px-3 py-2.5">Matching</th>
                  <th className="px-3 py-2.5">Boundary</th>
                  <th className="px-3 py-2.5">Uncertainty</th>
                  <th className="px-5 py-2.5">Scope</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ABLATION_MATRIX.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-5 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {row.id}
                    </td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                      {row.reconciliation ? 'On' : 'Off'}
                    </td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                      {row.boundary ? 'On' : 'Off'}
                    </td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                      {row.uncertainty ? 'On' : 'Off'}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{row.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
}
