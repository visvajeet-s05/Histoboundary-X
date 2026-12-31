import React, { useMemo, useState } from 'react';
import { useResearch } from '../../context/ResearchContext';
import {
  Button,
  EmptyState,
  PageHeader,
  SectionTitle,
  Surface,
  formatNum,
} from '../../components/common/UI';
import { SlideCanvasViewer } from '../../components/viewers/SlideCanvasViewer';

export function BoundariesPage() {
  const {
    activeSlide,
    activeArtifacts,
    selectedInstanceId,
    setSelectedInstanceId,
    setActiveModule,
    runAnalysisForSlide,
    analyzingSlideId,
  } = useResearch();
  const [viewMode, setViewMode] = useState<'overlay' | 'split' | 'boundary_only'>('split');
  const [showTileGrid, setShowTileGrid] = useState(true);
  const [opacity, setOpacity] = useState(0.8);

  const records = activeArtifacts.boundaries;
  const selectedRecord = useMemo(
    () => records.find((r) => r.instanceId === selectedInstanceId) ?? records[0] ?? null,
    [records, selectedInstanceId]
  );

  if (!activeSlide || records.length === 0) {
    return (
      <div className="mx-auto max-w-[1460px] space-y-5">
        <PageHeader title="Boundaries" description="Raw vs refined seam contour inspection" />
        <EmptyState
          title="No boundary records yet"
          description="Run live H&E segmentation and Python cross-tile reconciliation to generate seam contour refinement metrics."
          action={
            activeSlide ? (
              <Button
                variant="primary"
                disabled={Boolean(analyzingSlideId)}
                onClick={() => void runAnalysisForSlide(activeSlide.id)}
              >
                {analyzingSlideId ? 'Analyzing…' : 'Run Live Analysis'}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setActiveModule('slides')}>
                Open Slides &amp; Data
              </Button>
            )
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1460px] space-y-5">
      <PageHeader
        title="Boundaries"
        description={`${activeSlide.displayName} · ${records.length} seam contours`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setActiveModule('reconciliation')}>
              Tune Stitching
            </Button>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
            {([
              { id: 'split', label: 'Split' },
              { id: 'overlay', label: 'Overlay' },
              { id: 'boundary_only', label: 'Contours' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium ${
                  viewMode === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_300px]">
        <div className="space-y-2.5">
          <SlideCanvasViewer
            slide={activeSlide}
            tiles={activeArtifacts.tiles}
            instances={activeArtifacts.instances}
            layers={{
              original: viewMode !== 'boundary_only',
              tissueMask: false,
              tileGrid: showTileGrid,
              rawPredictions: viewMode === 'overlay' || viewMode === 'split',
              reconciledMasks: viewMode !== 'boundary_only',
              boundaryRefinement: true,
              uncertaintyMap: false,
            }}
            overlayOpacity={opacity}
            selectedInstanceId={selectedRecord?.instanceId ?? null}
            onSelectInstance={(inst) =>
              setSelectedInstanceId(inst?.globalInstanceId ?? inst?.localInstanceId ?? null)
            }
            splitMode={viewMode === 'split'}
            heightClass="h-[480px]"
          />

          <div className="flex flex-wrap items-center justify-between gap-4 text-[11px] text-slate-600 dark:text-slate-400">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={showTileGrid}
                onChange={(e) => setShowTileGrid(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0F766E]"
              />
              Tile seam grid
            </label>
            <div className="flex items-center gap-2">
              <span>Opacity</span>
              <input
                type="range"
                min={0.15}
                max={1}
                step={0.05}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-28"
              />
              <span className="font-mono tabular-nums">{Math.round(opacity * 100)}%</span>
            </div>
          </div>
        </div>

        <Surface className="h-fit p-4">
          <h2 className="border-b border-slate-100 pb-2 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
            Contour Metrics
          </h2>
          {selectedRecord ? (
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Instance</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {selectedRecord.instanceId}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Tiles</dt>
                <dd className="font-mono text-slate-800 dark:text-slate-200">
                  {selectedRecord.originTileIds.join(', ')}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Area (raw → ref)</dt>
                <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                  {selectedRecord.rawAreaPx} → {selectedRecord.refinedAreaPx} px²
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Area Δ</dt>
                <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                  {selectedRecord.areaDeltaPct > 0 ? '+' : ''}
                  {selectedRecord.areaDeltaPct.toFixed(1)}%
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Perimeter</dt>
                <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                  {selectedRecord.rawPerimeterPx} → {selectedRecord.refinedPerimeterPx} px
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Displacement</dt>
                <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                  {selectedRecord.boundaryDisplacementPx.toFixed(1)} px
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Overlap IoU</dt>
                <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                  {formatNum(selectedRecord.boundaryOverlapIoU, 2)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Compatibility</dt>
                <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                  {formatNum(selectedRecord.contourCompatibility, 2)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Continuity</dt>
                <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                  {formatNum(selectedRecord.continuityScore, 2)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
                <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {selectedRecord.conflictStatus === 'resolved'
                    ? 'Resolved'
                    : selectedRecord.conflictStatus === 'adjacent_preserved'
                    ? 'Adjacent preserved'
                    : selectedRecord.conflictStatus === 'seam_discontinuity'
                    ? 'Discontinuity'
                    : 'Abstained'}
                </dd>
              </div>
            </dl>
          ) : null}
        </Surface>
      </div>

      <Surface>
        <SectionTitle title="Seam Contours" />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-5 py-2.5">Instance</th>
                <th className="px-3 py-2.5">Tiles</th>
                <th className="px-3 py-2.5 text-right">Raw px²</th>
                <th className="px-3 py-2.5 text-right">Refined px²</th>
                <th className="px-3 py-2.5 text-right">Disp px</th>
                <th className="px-3 py-2.5 text-right">IoU</th>
                <th className="px-3 py-2.5 text-right">Continuity</th>
                <th className="px-5 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
              {records.map((r) => (
                <tr
                  key={r.instanceId}
                  onClick={() => setSelectedInstanceId(r.instanceId)}
                  className={`cursor-pointer ${
                    selectedRecord?.instanceId === r.instanceId
                      ? 'bg-teal-50/40 dark:bg-teal-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <td className="px-5 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                    {r.instanceId}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                    {r.originTileIds.join(', ')}
                  </td>
                  <td className="px-3 py-2.5 text-right dark:text-slate-200">{r.rawAreaPx}</td>
                  <td className="px-3 py-2.5 text-right dark:text-slate-200">{r.refinedAreaPx}</td>
                  <td className="px-3 py-2.5 text-right dark:text-slate-200">
                    {r.boundaryDisplacementPx.toFixed(1)}
                  </td>
                  <td className="px-3 py-2.5 text-right dark:text-slate-200">
                    {formatNum(r.boundaryOverlapIoU, 2)}
                  </td>
                  <td className="px-3 py-2.5 text-right dark:text-slate-200">
                    {formatNum(r.continuityScore, 2)}
                  </td>
                  <td className="px-5 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                    {r.conflictStatus === 'resolved'
                      ? 'Resolved'
                      : r.conflictStatus === 'adjacent_preserved'
                      ? 'Adjacent preserved'
                      : r.conflictStatus === 'seam_discontinuity'
                      ? 'Discontinuity'
                      : 'Abstained'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
}
