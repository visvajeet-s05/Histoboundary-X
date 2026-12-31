import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RotateCcw, SplitSquareHorizontal, Undo2, XCircle } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import type {
  AdjudicationDecision,
  AdjudicationRecord,
  ReliabilityState,
} from '../../types/research';
import {
  Button,
  EmptyState,
  MetricReadout,
  PageHeader,
  ReliabilityLabel,
  SectionTitle,
  Surface,
  formatNum,
} from '../../components/common/UI';
import {
  CalibrationReliabilityChart,
  RiskCoverageChart,
} from '../../components/charts/ScientificCharts';
import { SlideCanvasViewer } from '../../components/viewers/SlideCanvasViewer';
import { NucleusCropCanvas } from '../../components/viewers/NucleusCropCanvas';

const DECISION_LABELS: Record<AdjudicationDecision, { label: string; cls: string }> = {
  accept_match: { label: 'Accepted match', cls: 'text-emerald-700 dark:text-emerald-400' },
  keep_separate: { label: 'Kept separate', cls: 'text-indigo-700 dark:text-indigo-400' },
  reject_artifact: { label: 'Rejected artifact', cls: 'text-red-700 dark:text-red-400' },
};

export function UncertaintyPage() {
  const {
    activeSlide,
    activeArtifacts,
    selectedInstanceId,
    setSelectedInstanceId,
    adjudications,
    saveAdjudication,
    clearAdjudication,
    runAnalysisForSlide,
    analyzingSlideId,
  } = useResearch();

  const [stateFilter, setStateFilter] = useState<'all' | ReliabilityState>('all');
  const [bottomTab, setBottomTab] = useState<'queue' | 'calibration'>('queue');
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [noteDraft, setNoteDraft] = useState('');
  const [undoStack, setUndoStack] = useState<
    Array<{ instanceId: string; prev: AdjudicationRecord | undefined }>
  >([]);

  const summary = activeArtifacts.uncertainty;
  const instances = activeArtifacts.instances;

  const ranked = useMemo(() => {
    const list =
      stateFilter === 'all'
        ? instances
        : instances.filter((i) => i.reliabilityState === stateFilter);
    return [...list].sort((a, b) => {
      const maxA = Math.max(
        a.segmentationUncertainty ?? 0,
        a.associationUncertainty ?? 0,
        a.boundaryUncertainty ?? 0
      );
      const maxB = Math.max(
        b.segmentationUncertainty ?? 0,
        b.associationUncertainty ?? 0,
        b.boundaryUncertainty ?? 0
      );
      return maxB - maxA;
    });
  }, [instances, stateFilter]);

  const selectedInst = useMemo(() => {
    if (!selectedInstanceId) return ranked[0] ?? null;
    return (
      instances.find(
        (i) => i.globalInstanceId === selectedInstanceId || i.localInstanceId === selectedInstanceId
      ) ??
      ranked[0] ??
      null
    );
  }, [instances, ranked, selectedInstanceId]);

  const selectedKey = selectedInst ? selectedInst.globalInstanceId ?? selectedInst.localInstanceId : null;
  const existingAdj = selectedKey ? adjudications[selectedKey] : undefined;

  useEffect(() => {
    setNoteDraft(existingAdj?.note ?? '');
  }, [selectedKey, existingAdj?.note]);

  const reviewedCount = useMemo(
    () =>
      instances.filter((i) => Boolean(adjudications[i.globalInstanceId ?? i.localInstanceId])).length,
    [instances, adjudications]
  );

  const handleAdjudicate = useCallback(
    (decision: AdjudicationDecision) => {
      if (!selectedInst || !selectedKey || !activeSlide) return;
      const prev = adjudications[selectedKey];
      setUndoStack((stack) => [...stack.slice(-24), { instanceId: selectedKey, prev }]);
      saveAdjudication(selectedKey, activeSlide.id, decision, noteDraft, selectedInst.isDemo);

      if (autoAdvance && ranked.length > 1) {
        const currentIdx = ranked.findIndex(
          (i) => (i.globalInstanceId ?? i.localInstanceId) === selectedKey
        );
        for (let offset = 1; offset < ranked.length; offset++) {
          const candidate = ranked[(currentIdx + offset) % ranked.length];
          const candKey = candidate.globalInstanceId ?? candidate.localInstanceId;
          if (!adjudications[candKey]) {
            setSelectedInstanceId(candKey);
            return;
          }
        }
        const fallback = ranked[(currentIdx + 1) % ranked.length];
        setSelectedInstanceId(fallback.globalInstanceId ?? fallback.localInstanceId);
      }
    },
    [
      selectedInst,
      selectedKey,
      activeSlide,
      adjudications,
      saveAdjudication,
      noteDraft,
      autoAdvance,
      ranked,
      setSelectedInstanceId,
    ]
  );

  const handleRevertCurrent = useCallback(() => {
    if (!selectedKey) return;
    const prev = adjudications[selectedKey];
    if (!prev) return;
    setUndoStack((stack) => [...stack.slice(-24), { instanceId: selectedKey, prev }]);
    clearAdjudication(selectedKey);
  }, [selectedKey, adjudications, clearAdjudication]);

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const last = stack[stack.length - 1];
      if (last.prev) {
        saveAdjudication(
          last.instanceId,
          last.prev.slideId,
          last.prev.decision,
          last.prev.note,
          last.prev.isDemo
        );
      } else {
        clearAdjudication(last.instanceId);
      }
      setSelectedInstanceId(last.instanceId);
      return stack.slice(0, -1);
    });
  }, [saveAdjudication, clearAdjudication, setSelectedInstanceId]);

  const handleStepInstance = useCallback(
    (delta: number) => {
      if (ranked.length === 0) return;
      const currentIdx = ranked.findIndex(
        (i) => (i.globalInstanceId ?? i.localInstanceId) === selectedKey
      );
      const nextIdx =
        currentIdx === -1
          ? 0
          : (currentIdx + delta + ranked.length) % ranked.length;
      const next = ranked[nextIdx];
      setSelectedInstanceId(next.globalInstanceId ?? next.localInstanceId);
    },
    [ranked, selectedKey, setSelectedInstanceId]
  );

  useEffect(() => {
    if (!activeSlide || !summary) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'j') {
        e.preventDefault();
        handleStepInstance(1);
      } else if (key === 'k') {
        e.preventDefault();
        handleStepInstance(-1);
      } else if (key === 'a') {
        e.preventDefault();
        handleAdjudicate('accept_match');
      } else if (key === 's') {
        e.preventDefault();
        handleAdjudicate('keep_separate');
      } else if (key === 'r') {
        e.preventDefault();
        handleAdjudicate('reject_artifact');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSlide, summary, undoStack.length, handleUndo, handleStepInstance, handleAdjudicate]);

  if (!activeSlide || !summary) {
    return (
      <div className="mx-auto max-w-[1380px] space-y-6">
        <PageHeader
          index="Module 07 · Core Research Contribution C"
          title="Uncertainty & Reliability Studio"
          description="Separate segmentation, instance, cross-tile association, and boundary reconstruction uncertainties. Adjudicate uncertain cases with a persistent audit log."
        />
        <EmptyState
          title="No uncertainty records yet"
          description="Run live H&E segmentation and Python cross-tile reconciliation on the active slide to populate uncertainty scores and the adjudication queue."
          action={
            activeSlide ? (
              <Button
                variant="primary"
                disabled={Boolean(analyzingSlideId)}
                onClick={() => void runAnalysisForSlide(activeSlide.id)}
              >
                {analyzingSlideId ? 'Analyzing…' : 'Run Live Analysis'}
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const reviewPct = instances.length > 0 ? Math.round((reviewedCount / instances.length) * 100) : 0;

  return (
    <div className="mx-auto max-w-[1460px] space-y-5">
      <PageHeader
        title="Review Queue"
        description={`${activeSlide.displayName} · ${reviewedCount}/${instances.length} reviewed (${reviewPct}%) · ${summary.calibrated ? 'Calibrated' : 'Heuristic'}`}
        actions={
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 sm:flex">
              <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full bg-[#0F766E] transition-all"
                  style={{ width: `${reviewPct}%` }}
                />
              </div>
              <span className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                {reviewPct}%
              </span>
            </div>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setBottomTab('queue')}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                  bottomTab === 'queue'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Queue ({ranked.length})
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('calibration')}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                  bottomTab === 'calibration'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Calibration
              </button>
            </div>
          </div>
        }
      />

      <Surface className="grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0 dark:divide-slate-800">
        <MetricReadout label="Reliable" value={summary.reliableCount} />
        <MetricReadout label="Uncertain" value={summary.uncertainCount} />
        <MetricReadout label="Rejected" value={summary.rejectedCount} />
        <MetricReadout label="Reviewed" value={reviewedCount} detail={`of ${instances.length}`} />
        <MetricReadout label="Mean Seg U" value={formatNum(summary.meanSegUncertainty, 2)} />
        <MetricReadout label="ECE" value={formatNum(summary.expectedCalibrationError, 3)} />
      </Surface>

      {/* Spatial Heatmap + Adjudication Workbench */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Surface className="overflow-hidden lg:col-span-2">
          <SectionTitle
            title="Spatial Uncertainty Heatmap"
            subtitle="Click any nucleus to load it into the Manual-Review Adjudication panel"
          />
          <div className="p-4">
            <SlideCanvasViewer
              slide={activeSlide}
              tiles={activeArtifacts.tiles}
              instances={instances}
              layers={{
                original: true,
                tissueMask: false,
                tileGrid: true,
                rawPredictions: false,
                reconciledMasks: true,
                boundaryRefinement: false,
                uncertaintyMap: true,
              }}
              overlayOpacity={0.85}
              selectedInstanceId={selectedKey}
              onSelectInstance={(inst) =>
                setSelectedInstanceId(inst?.globalInstanceId ?? inst?.localInstanceId ?? null)
              }
              showMinimap
              heightClass="h-[380px]"
            />
          </div>
        </Surface>

        {/* Manual Review Adjudication Panel */}
        <Surface className="flex flex-col p-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Manual-Review Adjudication
            </h2>
            {undoStack.length > 0 ? (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Undo last adjudication (Ctrl/Cmd+Z)"
              >
                <Undo2 className="h-3 w-3" />
                Undo ({undoStack.length})
              </button>
            ) : null}
          </div>
          {!selectedInst || !selectedKey ? (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Select an instance from the map or queue below to record a review decision.
            </p>
          ) : (
            <div className="mt-3 flex flex-1 flex-col gap-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {selectedKey}
                </span>
                <ReliabilityLabel state={selectedInst.reliabilityState} />
              </div>

              {/* 1:1 High-magnification nucleus crop preview */}
              <NucleusCropCanvas slide={activeSlide} instance={selectedInst} />

              <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] tabular-nums dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                <span>Seg U: {formatNum(selectedInst.segmentationUncertainty, 2)}</span>
                <span>Inst U: {formatNum(selectedInst.instanceUncertainty, 2)}</span>
                <span>Assoc U: {formatNum(selectedInst.associationUncertainty, 2)}</span>
                <span>Bnd U: {formatNum(selectedInst.boundaryUncertainty, 2)}</span>
              </div>

              <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                {selectedInst.reconciliationHistory[selectedInst.reconciliationHistory.length - 1]}
              </p>

              <label className="block text-slate-700 dark:text-slate-300">
                <span className="font-medium">Reviewer rationale note</span>
                <textarea
                  rows={2}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Document chromatin boundary evidence, split clue, or artifact reason..."
                  className="mt-1 w-full rounded border border-slate-300 bg-white p-2 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={(e) => setAutoAdvance(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0F766E]"
                />
                Auto-advance to next unreviewed nucleus
              </label>

              <div className="grid grid-cols-1 gap-2">
                <Button variant="primary" onClick={() => handleAdjudicate('accept_match')}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Accept match / valid nucleus
                </Button>
                <Button variant="secondary" onClick={() => handleAdjudicate('keep_separate')}>
                  <SplitSquareHorizontal className="h-3.5 w-3.5" />
                  Split / keep separate
                </Button>
                <Button variant="danger" onClick={() => handleAdjudicate('reject_artifact')}>
                  <XCircle className="h-3.5 w-3.5" />
                  Reject as artifact
                </Button>
              </div>

              <div className="mt-auto space-y-2 border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800">
                {existingAdj ? (
                  <div className="flex items-center justify-between">
                    <span className={DECISION_LABELS[existingAdj.decision].cls + ' font-medium'}>
                      Saved: {DECISION_LABELS[existingAdj.decision].label}
                    </span>
                    <button
                      type="button"
                      onClick={handleRevertCurrent}
                      className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Revert
                    </button>
                  </div>
                ) : null}
                <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  Keys: J/K next/prev · A accept · S split · R reject · Ctrl/⌘+Z undo
                </p>
              </div>
            </div>
          )}
        </Surface>
      </div>

      {bottomTab === 'calibration' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Surface className="p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Calibration Reliability
            </h2>
            <p className="mt-0.5 mb-3 text-xs text-slate-500 dark:text-slate-400">
              Observed accuracy vs predicted confidence
            </p>
            <CalibrationReliabilityChart bins={summary.calibrationBins} />
          </Surface>

          <Surface className="p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Risk-Coverage Curve
            </h2>
            <p className="mt-0.5 mb-3 text-xs text-slate-500 dark:text-slate-400">
              Error rate vs abstention threshold
            </p>
            <RiskCoverageChart points={summary.riskCoverageCurve} />
          </Surface>
        </div>
      ) : (
        <Surface>
          <SectionTitle
            title="Ranked Review Queue"
            action={
              <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
                {(['all', 'uncertain', 'rejected', 'reliable'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStateFilter(k)}
                    className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium capitalize ${
                      stateFilter === k
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-5 py-2.5">Instance</th>
                  <th className="px-3 py-2.5">State</th>
                  <th className="px-3 py-2.5">Adjudication</th>
                  <th className="px-3 py-2.5 text-right">Seg U</th>
                  <th className="px-3 py-2.5 text-right">Assoc U</th>
                  <th className="px-3 py-2.5 text-right">Bnd U</th>
                  <th className="px-5 py-2.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                {ranked.map((inst) => {
                  const key = inst.globalInstanceId ?? inst.localInstanceId;
                  const adj = adjudications[key];
                  return (
                    <tr
                      key={inst.localInstanceId}
                      onClick={() => setSelectedInstanceId(key)}
                      className={`cursor-pointer ${
                        selectedKey === key
                          ? 'bg-teal-50/40 dark:bg-teal-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="px-5 py-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {key}
                      </td>
                      <td className="px-3 py-2.5">
                        <ReliabilityLabel state={inst.reliabilityState} />
                      </td>
                      <td className="px-3 py-2.5">
                        {adj ? (
                          <span className={`font-medium ${DECISION_LABELS[adj.decision].cls}`}>
                            {DECISION_LABELS[adj.decision].label}
                          </span>
                        ) : (
                          <span className="text-slate-400">Pending</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                        {formatNum(inst.segmentationUncertainty, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                        {formatNum(inst.associationUncertainty, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono dark:text-slate-200">
                        {formatNum(inst.boundaryUncertainty, 2)}
                      </td>
                      <td className="max-w-xs truncate px-5 py-2.5 text-slate-600 dark:text-slate-400">
                        {adj?.note ||
                          inst.reconciliationHistory[inst.reconciliationHistory.length - 1]}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
}
