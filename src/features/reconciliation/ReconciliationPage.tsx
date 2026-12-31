import React, { useMemo, useState } from 'react';
import { Loader2, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import type { AssociationDecision, CandidateAssociation } from '../../types/research';
import {
  Button,
  DecisionLabel,
  EmptyState,
  InlineNotice,
  MetricReadout,
  PageHeader,
  SectionTitle,
  Surface,
  formatNum,
} from '../../components/common/UI';
import { TileSeamCanvas } from '../../components/viewers/TileSeamCanvas';
import { BoundaryStitchingTuner } from '../../components/reconciliation/BoundaryStitchingTuner';

export function ReconciliationPage() {
  const {
    activeSlide,
    activeArtifacts,
    overlapPx,
    setOverlapPx,
    reconciliationParams,
    setReconciliationParams,
    rerunReconciliation,
    analyzingSlideId,
    analysisProgress,
    analysisError,
    theme,
  } = useResearch();

  const isDark = theme === 'dark';

  const isRunning = activeSlide !== null && analyzingSlideId === activeSlide.id;

  const [studioMode, setStudioMode] = useState<'reconcile' | 'tuner'>('reconcile');
  const [filter, setFilter] = useState<'all' | AssociationDecision>('all');
  const [tableView, setTableView] = useState<'associations' | 'b2_vs_p1'>('associations');
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const candidates = activeArtifacts.candidates;
  const recon = activeArtifacts.reconciliation;

  const previewDecision = (c: CandidateAssociation): AssociationDecision => {
    if (reconciliationParams.preventAdjacentMerge && c.category === 'adjacent_distinct') {
      return 'rejected';
    }
    if (reconciliationParams.strategy === 'iou_baseline') {
      return c.spatialOverlapIoU >= 0.45 ? 'matched' : 'rejected';
    }
    if (
      c.matchingScore >= reconciliationParams.minScoreAccept &&
      c.centroidDistancePx <= reconciliationParams.maxCentroidDistPx &&
      c.boundaryCompatibility >= reconciliationParams.minBoundaryCompat
    ) {
      return 'matched';
    }
    if (c.matchingScore >= reconciliationParams.minScoreReview) {
      return 'needs_review';
    }
    return 'rejected';
  };

  const b2Decision = (c: CandidateAssociation): AssociationDecision =>
    c.spatialOverlapIoU >= 0.45 ? 'matched' : 'rejected';

  const p1Decision = (c: CandidateAssociation): AssociationDecision => {
    if (reconciliationParams.preventAdjacentMerge && c.category === 'adjacent_distinct') {
      return 'rejected';
    }
    if (
      c.matchingScore >= reconciliationParams.minScoreAccept &&
      c.centroidDistancePx <= reconciliationParams.maxCentroidDistPx &&
      c.boundaryCompatibility >= reconciliationParams.minBoundaryCompat
    ) {
      return 'matched';
    }
    if (c.matchingScore >= reconciliationParams.minScoreReview) {
      return 'needs_review';
    }
    return 'rejected';
  };

  const diffRows = useMemo(
    () =>
      candidates.map((c) => {
        const b2 = b2Decision(c);
        const p1 = p1Decision(c);
        const disagrees = b2 !== p1;
        return { c, b2, p1, disagrees };
      }),
    [candidates, reconciliationParams]
  );

  const disagreementCount = useMemo(
    () => diffRows.filter((row) => row.disagrees).length,
    [diffRows]
  );

  const filtered = useMemo(
    () => (filter === 'all' ? candidates : candidates.filter((c) => c.decision === filter)),
    [candidates, filter]
  );

  const selected: CandidateAssociation | null = useMemo(() => {
    if (!selectedCandidateId) return candidates[0] ?? null;
    return candidates.find((c) => c.candidateId === selectedCandidateId) ?? candidates[0] ?? null;
  }, [candidates, selectedCandidateId]);

  const handleRunReconciliation = async () => {
    setNotice(null);
    if (!activeSlide) {
      setNotice('Select a slide before running Python reconciliation.');
      return;
    }
    await rerunReconciliation(reconciliationParams);
    setNotice(`Python reconciler updated live with strategy "${reconciliationParams.strategy}".`);
  };

  return (
    <div className="mx-auto max-w-[1380px] space-y-6">
      <PageHeader
        title="Reconciliation"
        description={`${activeSlide ? activeSlide.displayName : 'No slide'} · ${candidates.length} seam pairs · ${disagreementCount} B2/P1 deltas${
          activeArtifacts.durationMs ? ` · ${activeArtifacts.durationMs} ms` : ''
        }`}
        actions={
          <>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setStudioMode('reconcile')}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                  studioMode === 'reconcile'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Matching Graph
              </button>
              <button
                type="button"
                onClick={() => setStudioMode('tuner')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                  studioMode === 'tuner'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                Stitching Tuner
              </button>
            </div>
            <Button variant="primary" disabled={isRunning} onClick={() => void handleRunReconciliation()}>
              {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {isRunning ? 'Reconciling…' : 'Run Python Reconciler'}
            </Button>
          </>
        }
      />

      {notice ? <InlineNotice tone="teal">{notice}</InlineNotice> : null}
      {analysisError ? <InlineNotice tone="red">{analysisError}</InlineNotice> : null}

      {studioMode === 'tuner' ? (
        <BoundaryStitchingTuner
          slide={activeSlide}
          instances={activeArtifacts.instances}
          candidates={candidates}
          overlapPx={overlapPx}
          reconciliationParams={reconciliationParams}
          onApplyToReconciler={(nextParams, nextOverlapPx) => {
            setReconciliationParams(nextParams);
            setOverlapPx(nextOverlapPx);
            void rerunReconciliation(nextParams);
            setNotice(
              `Applied stitching thresholds (overlap ${nextOverlapPx}px, min compat ${nextParams.minBoundaryCompat.toFixed(2)}, accept ${nextParams.minScoreAccept.toFixed(2)}) and re-ran Python reconciler.`
            );
          }}
        />
      ) : null}
      {isRunning && analysisProgress ? (
        <Surface className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
          <span className="text-slate-700 dark:text-slate-300">{analysisProgress.stage}</span>
          <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">{analysisProgress.progressPct}%</span>
        </Surface>
      ) : null}

      {recon ? (
        <Surface className="grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0 dark:divide-slate-800">
          <MetricReadout label="Raw Local IDs" value={recon.totalRawInstances} />
          <MetricReadout label="Global IDs Assigned" value={recon.totalGlobalInstances} />
          <MetricReadout label="Duplicates Removed" value={recon.duplicatesRemoved} />
          <MetricReadout label="Fragments Reconciled" value={recon.fragmentsReconciled} />
          <MetricReadout label="Ambiguous / Review" value={recon.ambiguousPairs} />
          <MetricReadout label="Adjacent Rejected" value={recon.rejectedPairs} />
        </Surface>
      ) : null}

      {candidates.length === 0 ? (
        <EmptyState
          title="No cross-tile candidate associations yet"
          description="Run the Python reconciler to segment the active slide and match cross-tile seam fragments directly with the research engine."
          action={
            <Button
              variant="primary"
              disabled={isRunning || !activeSlide}
              onClick={() => void handleRunReconciliation()}
            >
              {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {isRunning ? 'Reconciling…' : 'Run Python Reconciler'}
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left 2 columns: Zoomed Tile-Seam Crop + Bipartite Graph */}
          <div className="space-y-6 lg:col-span-2">
            {selected ? (
              <Surface>
                <SectionTitle
                  title={`Side-by-Side Zoomed Seam Inspector · ${selected.candidateId}`}
                  subtitle={`${selected.tileAId} ↔ ${selected.tileBId} · ${selected.instanceAId} ↔ ${selected.instanceBId}`}
                  action={<DecisionLabel decision={selected.decision} />}
                />
                <div className="space-y-4 p-5">
                  <TileSeamCanvas
                    slide={activeSlide}
                    candidate={selected}
                    instances={activeArtifacts.instances}
                  />
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {selected.decisionReason}
                  </p>
                  <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 font-mono text-[11px] text-slate-700 tabular-nums sm:grid-cols-6 dark:border-slate-800 dark:text-slate-200">
                    <div>
                      <span className="block font-sans text-slate-400">IoU</span>
                      {formatNum(selected.spatialOverlapIoU, 2)}
                    </div>
                    <div>
                      <span className="block font-sans text-slate-400">Centroid Δ</span>
                      {selected.centroidDistancePx.toFixed(1)} px
                    </div>
                    <div>
                      <span className="block font-sans text-slate-400">Area Ratio</span>
                      {formatNum(selected.areaRatio, 2)}
                    </div>
                    <div>
                      <span className="block font-sans text-slate-400">Shape Sim</span>
                      {formatNum(selected.shapeSimilarity, 2)}
                    </div>
                    <div>
                      <span className="block font-sans text-slate-400">Bnd Compat</span>
                      {formatNum(selected.boundaryCompatibility, 2)}
                    </div>
                    <div>
                      <span className="block font-sans text-slate-400">Score ± U</span>
                      {formatNum(selected.matchingScore, 2)} ± {formatNum(selected.scoreUncertainty, 2)}
                    </div>
                  </div>
                </div>
              </Surface>
            ) : null}

            <Surface>
              <SectionTitle
                title="Tile-Boundary Matching Graph"
                subtitle="Click any pair to focus both the zoomed seam crop above and the feature breakdown"
              />
              <div className="max-h-[420px] overflow-x-auto overflow-y-auto p-5">
                {(() => {
                  const graphItems = candidates.slice(0, 40);
                  const svgH = Math.max(220, 62 + graphItems.length * 44);
                  const nodeBg = isDark ? '#07141A' : '#FFFFFF';
                  const nodeBgSel = isDark ? '#0F2933' : '#F0FDFA';
                  const nodeBorder = isDark ? 'rgba(94, 234, 212, 0.25)' : '#CBD5E1';
                  const nodeText = isDark ? '#E2F8F5' : '#0F172A';
                  const headText = isDark ? '#CCFBF1' : '#334155';
                  const subHeadText = isDark ? '#64748B' : '#64748B';
                  const seamLine = isDark ? 'rgba(94, 234, 212, 0.22)' : '#CBD5E1';
                  return (
                    <>
                    {candidates.length > graphItems.length ? (
                      <p className="mb-2 font-mono text-[10px] text-slate-500 dark:text-teal-200/60">
                        Showing first {graphItems.length} of {candidates.length} pairs in graph (all pairs available in table below).
                      </p>
                    ) : null}
                    <svg
                      viewBox={`0 0 680 ${svgH}`}
                      className="w-full min-w-[520px]"
                      style={{ height: svgH }}
                      role="img"
                      aria-label="Cross-tile bipartite instance matching graph"
                    >
                      <text x="115" y="22" textAnchor="middle" fill={headText} fontSize="11.5" fontWeight="600">
                        Tile A Local Instances
                      </text>
                      <text x="565" y="22" textAnchor="middle" fill={headText} fontSize="11.5" fontWeight="600">
                        Tile B Local Instances
                      </text>
                      <text x="340" y="22" textAnchor="middle" fill={subHeadText} fontSize="10.5">
                        Seam / Overlap Zone
                      </text>
                      <line x1="340" y1="34" x2="340" y2={svgH - 12} stroke={seamLine} strokeDasharray="5 5" />

                      {graphItems.map((c, idx) => {
                        const y = 62 + idx * 44;
                        const isSelected = selected?.candidateId === c.candidateId;
                        const strokeColor =
                          c.decision === 'matched'
                            ? '#10B981'
                            : c.decision === 'rejected'
                            ? '#EF4444'
                            : '#F59E0B';
                        const dash =
                          c.decision === 'rejected'
                            ? '4 4'
                            : c.decision === 'ambiguous' || c.decision === 'needs_review'
                            ? '7 3'
                            : undefined;

                        return (
                          <g
                            key={c.candidateId}
                            onClick={() => setSelectedCandidateId(c.candidateId)}
                            className="cursor-pointer"
                          >
                            <line
                              x1="196"
                              y1={y}
                              x2="484"
                              y2={y}
                              stroke={strokeColor}
                              strokeWidth={isSelected ? 2.75 : 1.6}
                              strokeDasharray={dash}
                            />
                            <rect
                              x="294"
                              y={y - 11}
                              width="92"
                              height="22"
                              rx="11"
                              fill={isSelected ? (isDark ? '#14B8A6' : '#0B1220') : nodeBg}
                              stroke={strokeColor}
                              strokeWidth="1.1"
                            />
                            <text
                              x="340"
                              y={y + 4}
                              textAnchor="middle"
                              fontSize="10.5"
                              fontFamily="IBM Plex Mono, monospace"
                              fontWeight={isSelected ? '600' : '500'}
                              fill={isSelected ? (isDark ? '#031317' : '#FFFFFF') : nodeText}
                            >
                              S = {c.matchingScore.toFixed(2)}
                            </text>

                            <rect
                              x="34"
                              y={y - 15}
                              width="162"
                              height="30"
                              rx="6"
                              fill={isSelected ? nodeBgSel : nodeBg}
                              stroke={isSelected ? '#2DD4BF' : nodeBorder}
                              strokeWidth={isSelected ? 1.8 : 1}
                            />
                            <text
                              x="115"
                              y={y + 4}
                              textAnchor="middle"
                              fontSize="11"
                              fontFamily="IBM Plex Mono, monospace"
                              fill={nodeText}
                            >
                              {c.instanceAId}
                            </text>

                            <rect
                              x="484"
                              y={y - 15}
                              width="162"
                              height="30"
                              rx="6"
                              fill={isSelected ? nodeBgSel : nodeBg}
                              stroke={isSelected ? '#2DD4BF' : nodeBorder}
                              strokeWidth={isSelected ? 1.8 : 1}
                            />
                            <text
                              x="565"
                              y={y + 4}
                              textAnchor="middle"
                              fontSize="11"
                              fontFamily="IBM Plex Mono, monospace"
                              fill={nodeText}
                            >
                              {c.instanceBId}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                    </>
                  );
                })()}
              </div>
            </Surface>
          </div>

          {/* Right Column: Persisted Matching Parameters */}
          <Surface className="h-fit space-y-4 p-5">
            <h2 className="border-b border-slate-100 pb-2.5 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              Matching Configuration (Saved)
            </h2>

            <label className="block text-xs text-slate-700 dark:text-slate-300">
              <span className="font-medium">Association strategy</span>
              <select
                value={reconciliationParams.strategy}
                onChange={(e) =>
                  setReconciliationParams({
                    ...reconciliationParams,
                    strategy: e.target.value as typeof reconciliationParams.strategy,
                  })
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="constrained_bipartite">Constrained bipartite matching (P1)</option>
                <option value="graph_clustering">Graph clustering with constraints</option>
                <option value="iou_baseline">Simple IoU threshold (B2 baseline)</option>
              </select>
            </label>

            <div>
              <div className="flex justify-between text-xs text-slate-700 dark:text-slate-300">
                <span className="font-medium">Accept score threshold</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-teal-200">
                  {reconciliationParams.minScoreAccept.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={0.95}
                step={0.02}
                value={reconciliationParams.minScoreAccept}
                onChange={(e) =>
                  setReconciliationParams({
                    ...reconciliationParams,
                    minScoreAccept: Number(e.target.value),
                  })
                }
                className="mt-1 w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-700 dark:text-slate-300">
                <span className="font-medium">Review / abstention floor</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-teal-200">
                  {reconciliationParams.minScoreReview.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.7}
                step={0.02}
                value={reconciliationParams.minScoreReview}
                onChange={(e) =>
                  setReconciliationParams({
                    ...reconciliationParams,
                    minScoreReview: Number(e.target.value),
                  })
                }
                className="mt-1 w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-700 dark:text-slate-300">
                <span className="font-medium">Max centroid distance</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-teal-200">
                  {reconciliationParams.maxCentroidDistPx} px
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={64}
                step={2}
                value={reconciliationParams.maxCentroidDistPx}
                onChange={(e) =>
                  setReconciliationParams({
                    ...reconciliationParams,
                    maxCentroidDistPx: Number(e.target.value),
                  })
                }
                className="mt-1 w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-700 dark:text-slate-300">
                <span className="font-medium">Min boundary compatibility</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-teal-200">
                  {reconciliationParams.minBoundaryCompat.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.9}
                step={0.05}
                value={reconciliationParams.minBoundaryCompat}
                onChange={(e) =>
                  setReconciliationParams({
                    ...reconciliationParams,
                    minBoundaryCompat: Number(e.target.value),
                  })
                }
                className="mt-1 w-full"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={reconciliationParams.preventAdjacentMerge}
                onChange={(e) =>
                  setReconciliationParams({
                    ...reconciliationParams,
                    preventAdjacentMerge: e.target.checked,
                  })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-[#0F766E]"
              />
              <span>
                Enforce boundary convexity guard to prevent merging separate adjacent nuclei
              </span>
            </label>

            <div className="border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Saved locally · updates live preview column
            </div>
          </Surface>
        </div>
      )}

      {candidates.length > 0 ? (
        <Surface>
          <SectionTitle
            title={
              tableView === 'associations'
                ? 'Candidate Pair Associations'
                : 'B2 (IoU ≥ 0.45) vs P1 (Constrained Bipartite) Decision Diff'
            }
            subtitle={
              tableView === 'associations'
                ? 'Compares recorded decision against live client-side parameter preview'
                : `${disagreementCount} of ${candidates.length} pairs differ under current P1 thresholds (client-side preview)`
            }
            action={
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setTableView('associations')}
                    className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                      tableView === 'associations'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Associations
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableView('b2_vs_p1')}
                    className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                      tableView === 'b2_vs_p1'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    B2 vs P1 Diff ({disagreementCount})
                  </button>
                </div>

                {tableView === 'associations' ? (
                  <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
                    {(['all', 'matched', 'ambiguous', 'needs_review', 'rejected'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setFilter(k)}
                        className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                          filter === k
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {k === 'all' ? 'All' : k === 'needs_review' ? 'Review' : k}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            }
          />
          {tableView === 'associations' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-5 py-2.5">Pair</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5 text-right">IoU</th>
                    <th className="px-3 py-2.5 text-right">Centroid Δ</th>
                    <th className="px-3 py-2.5 text-right">Score</th>
                    <th className="px-3 py-2.5">Recorded</th>
                    <th className="px-5 py-2.5">Threshold Preview</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                  {filtered.map((c) => {
                    const preview = previewDecision(c);
                    return (
                      <tr
                        key={c.candidateId}
                        onClick={() => setSelectedCandidateId(c.candidateId)}
                        className={`cursor-pointer ${
                          selected?.candidateId === c.candidateId
                            ? 'bg-teal-50/40 dark:bg-teal-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="px-5 py-3 font-mono text-slate-900 dark:text-slate-100">
                          {c.instanceAId} ↔ {c.instanceBId}
                        </td>
                        <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                          {c.category === 'duplicate_overlap'
                            ? 'Overlap duplicate'
                            : c.category === 'boundary_fragment'
                            ? 'Boundary fragment'
                            : c.category === 'adjacent_distinct'
                            ? 'Adjacent distinct'
                            : 'Ambiguous'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono dark:text-slate-200">
                          {formatNum(c.spatialOverlapIoU, 2)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono dark:text-slate-200">
                          {c.centroidDistancePx.toFixed(1)} px
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-medium dark:text-slate-100">
                          {formatNum(c.matchingScore, 2)}
                        </td>
                        <td className="px-3 py-3">
                          <DecisionLabel decision={c.decision} />
                        </td>
                        <td className="px-5 py-3">
                          <DecisionLabel decision={preview} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-5 py-2.5">Pair</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5 text-right">IoU</th>
                    <th className="px-3 py-2.5 text-right">Bnd Compat</th>
                    <th className="px-3 py-2.5">B2 (IoU ≥ 0.45)</th>
                    <th className="px-3 py-2.5">P1 (Constrained)</th>
                    <th className="px-5 py-2.5">Delta Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                  {diffRows.map(({ c, b2, p1, disagrees }) => (
                    <tr
                      key={c.candidateId}
                      onClick={() => setSelectedCandidateId(c.candidateId)}
                      className={`cursor-pointer ${
                        disagrees
                          ? 'bg-amber-50/50 hover:bg-amber-50 dark:bg-amber-950/30 dark:hover:bg-amber-950/50'
                          : selected?.candidateId === c.candidateId
                          ? 'bg-teal-50/40 dark:bg-teal-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="px-5 py-3 font-mono text-slate-900 dark:text-slate-100">
                        {c.instanceAId} ↔ {c.instanceBId}
                      </td>
                      <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                        {c.category === 'duplicate_overlap'
                          ? 'Overlap duplicate'
                          : c.category === 'boundary_fragment'
                          ? 'Boundary fragment'
                          : c.category === 'adjacent_distinct'
                          ? 'Adjacent distinct'
                          : 'Ambiguous'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono dark:text-slate-200">
                        {formatNum(c.spatialOverlapIoU, 2)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono dark:text-slate-200">
                        {formatNum(c.boundaryCompatibility, 2)}
                      </td>
                      <td className="px-3 py-3">
                        <DecisionLabel decision={b2} />
                      </td>
                      <td className="px-3 py-3">
                        <DecisionLabel decision={p1} />
                      </td>
                      <td className="px-5 py-3 text-slate-700 dark:text-slate-300">
                        {disagrees
                          ? c.category === 'boundary_fragment'
                            ? 'P1 recovers / flags low-IoU seam fragment missed by B2'
                            : c.category === 'adjacent_distinct'
                            ? 'P1 prevents merging distinct adjacent nuclei'
                            : 'P1 abstains / reclassifies relative to B2 IoU rule'
                          : 'B2 and P1 agree'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      ) : null}
    </div>
  );
}
