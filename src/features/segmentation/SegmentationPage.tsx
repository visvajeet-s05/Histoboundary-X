import React, { useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import { generateTileGrid } from '../../utils/geometry';
import { runThresholdSweep } from '../../services/histoEngine';
import type { ThresholdSweepRow } from '../../types/research';
import { TileContactSheet } from '../../components/viewers/TileContactSheet';
import { LiveTileStreamPanel } from '../../components/viewers/LiveTileStreamPanel';
import {
  Button,
  InlineNotice,
  PageHeader,
  SectionTitle,
  Surface,
} from '../../components/common/UI';

export function SegmentationPage() {
  const {
    activeSlide,
    models,
    tileSize,
    setTileSize,
    overlapPx,
    setOverlapPx,
    detectionThreshold,
    setDetectionThreshold,
    minNucleusAreaPx,
    setMinNucleusAreaPx,
    stainNormalization,
    setStainNormalization,
    activeArtifacts,
    setActiveModule,
    analyzingSlideId,
    analysisProgress,
    analysisError,
    runAnalysisForSlide,
  } = useResearch();

  const [selectedModelId, setSelectedModelId] = useState(models[0]?.id ?? 'he-deconv-otsu');
  const [batchSize, setBatchSize] = useState(8);
  const [device, setDevice] = useState<'auto' | 'cuda' | 'cpu'>('cpu');
  const [preserveProbMaps, setPreserveProbMaps] = useState(true);
  const [runError, setRunError] = useState<string | null>(null);
  const [tileTab, setTileTab] = useState<'table' | 'sheet'>('sheet');
  const [sweeping, setSweeping] = useState(false);
  const [sweepRows, setSweepRows] = useState<ThresholdSweepRow[]>([]);

  const selectedModel = models.find((m) => m.id === selectedModelId) ?? models[0];
  const isAnalyzing = activeSlide !== null && analyzingSlideId === activeSlide.id;

  const previewTiles =
    activeArtifacts.tiles.length > 0
      ? activeArtifacts.tiles
      : activeSlide?.metadata.widthPx && activeSlide?.metadata.heightPx
      ? generateTileGrid(
          activeSlide.id,
          activeSlide.metadata.widthPx,
          activeSlide.metadata.heightPx,
          tileSize,
          overlapPx
        )
      : [];

  const handleStartJob = async () => {
    setRunError(null);
    if (!activeSlide) {
      setRunError('Select a slide first.');
      return;
    }
    if (!selectedModel?.available) {
      setRunError(
        `"${selectedModel?.name ?? 'Selected model'}" requires external PyTorch GPU weights. Choose "Ruifrok–Johnston H&E Deconvolution" for live CPU analysis.`
      );
      return;
    }

    await runAnalysisForSlide(activeSlide.id, {
      tileSize,
      overlapPx,
      detectionThreshold,
      minNucleusAreaPx,
      stainNormalization,
    });
  };

  const handleRunSweep = async () => {
    if (!activeSlide?.imageUrl) return;
    setSweeping(true);
    setRunError(null);
    try {
      const rows = await runThresholdSweep({
        slide: activeSlide,
        tileSize,
        overlapPx,
        centerThreshold: detectionThreshold,
        minNucleusAreaPx,
        stainNormalization,
      });
      setSweepRows(rows);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Sensitivity sweep failed.');
    } finally {
      setSweeping(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1460px] space-y-5">
      <PageHeader
        title="Segmentation"
        description={`${activeSlide ? activeSlide.displayName : 'No slide'} · ${tileSize}px tile / ${overlapPx}px overlap · ${previewTiles.length} tiles`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setActiveModule('viewer')}>
              Inspect in Viewer
            </Button>
            <Button variant="secondary" onClick={() => setActiveModule('reconciliation')}>
              Reconcile Seams
            </Button>
          </>
        }
      />

      {/* Asymmetric Split Console: Parameter Rail + Live Tile Contact Sheet */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[330px_1fr]">
        <Surface className="h-fit space-y-4 p-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Model</p>
            {models.map((m) => {
              const selected = m.id === selectedModel?.id;
              return (
                <label
                  key={m.id}
                  className={`flex cursor-pointer items-start gap-2.5 rounded border p-2.5 text-xs transition-colors ${
                    selected
                      ? 'border-[#0F766E] bg-teal-50/40 dark:bg-teal-950/40'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <input
                    type="radio"
                    name="segmentation-model"
                    checked={selected}
                    onChange={() => setSelectedModelId(m.id)}
                    className="mt-0.5 h-3.5 w-3.5 accent-[#0F766E]"
                  />
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{m.name}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {m.available ? `Ready · ${m.device}` : 'Weights not mounted'}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <label className="text-slate-700 dark:text-slate-300">
              <span className="font-medium">Tile px</span>
              <select
                value={tileSize}
                onChange={(e) => setTileSize(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value={256}>256</option>
                <option value={384}>384</option>
                <option value={448}>448</option>
                <option value={512}>512</option>
              </select>
            </label>
            <label className="text-slate-700 dark:text-slate-300">
              <span className="font-medium">Overlap px</span>
              <select
                value={overlapPx}
                onChange={(e) => setOverlapPx(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value={0}>0 (B1)</option>
                <option value={32}>32</option>
                <option value={64}>64</option>
                <option value={96}>96</option>
                <option value={128}>128</option>
              </select>
            </label>
            <label className="text-slate-700 dark:text-slate-300">
              <span className="font-medium">Batch</span>
              <input
                type="number"
                min={1}
                max={64}
                value={batchSize}
                onChange={(e) => setBatchSize(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </label>
            <label className="text-slate-700 dark:text-slate-300">
              <span className="font-medium">Device</span>
              <select
                value={device}
                onChange={(e) => setDevice(e.target.value as typeof device)}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="auto">Auto</option>
                <option value="cuda">CUDA</option>
                <option value="cpu">CPU</option>
              </select>
            </label>
          </div>

          <label className="block text-xs text-slate-700 dark:text-slate-300">
            <span className="font-medium">Stain normalization</span>
            <select
              value={stainNormalization}
              onChange={(e) => setStainNormalization(e.target.value as 'none' | 'macenko' | 'reinhard')}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="none">None (raw OD)</option>
              <option value="macenko">Macenko OD percentile</option>
              <option value="reinhard">Reinhard mean/std OD</option>
            </select>
          </label>

          <div className="text-xs">
            <div className="flex justify-between text-slate-700 dark:text-slate-300">
              <span className="font-medium">Detection threshold</span>
              <span className="font-mono tabular-nums">{detectionThreshold.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={detectionThreshold}
              onChange={(e) => setDetectionThreshold(Number(e.target.value))}
              className="mt-1 w-full"
            />
          </div>

          <label className="block text-xs text-slate-700 dark:text-slate-300">
            <span className="font-medium">Min nucleus area (px²)</span>
            <input
              type="number"
              min={15}
              max={1000}
              value={minNucleusAreaPx}
              onChange={(e) => setMinNucleusAreaPx(Number(e.target.value))}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={preserveProbMaps}
              onChange={(e) => setPreserveProbMaps(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0F766E]"
            />
            Compute multi-threshold uncertainty
          </label>

          <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <Button
              variant="primary"
              disabled={isAnalyzing}
              onClick={() => void handleStartJob()}
              className="w-full"
            >
              {isAnalyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {isAnalyzing ? `Analyzing ${analysisProgress?.progressPct ?? 0}%` : 'Run Live Analysis'}
            </Button>
            <Button
              variant="secondary"
              disabled={sweeping || !activeSlide?.imageUrl}
              onClick={() => void handleRunSweep()}
              className="w-full"
            >
              {sweeping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {sweeping ? 'Sweeping thresholds…' : 'Compare 3 Thresholds'}
            </Button>
          </div>

          {sweepRows.length > 0 ? (
            <div className="rounded border border-slate-200 bg-slate-50/70 p-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-800/50">
              <p className="mb-1.5 font-medium text-slate-700 dark:text-slate-200">
                Sensitivity Sweep (live pixels)
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-700">
                {sweepRows.map((r) => (
                  <button
                    key={r.threshold}
                    type="button"
                    onClick={() => setDetectionThreshold(r.threshold)}
                    className="flex w-full items-center justify-between py-1.5 text-left font-mono tabular-nums hover:text-teal-700 dark:hover:text-teal-400"
                  >
                    <span className="font-sans text-slate-600 dark:text-slate-300">
                      {r.threshold.toFixed(2)} ({r.label})
                    </span>
                    <span className="text-slate-900 dark:text-slate-100">
                      {r.rawCount} · {r.meanAreaPx}px²
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                Click any row to apply threshold.
              </p>
            </div>
          ) : null}

          {activeArtifacts.skippedBackgroundTiles ? (
            <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Auto-skipped {activeArtifacts.skippedBackgroundTiles} empty background tile(s).
            </p>
          ) : null}

          {runError ? <InlineNotice tone="amber">{runError}</InlineNotice> : null}
          {analysisError ? <InlineNotice tone="red">{analysisError}</InlineNotice> : null}

          {analysisProgress ? (
            <div className="rounded border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/60">
              <div className="flex items-center justify-between font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
                <span>{analysisProgress.nucleiSoFar} nuclei</span>
                <span>{analysisProgress.progressPct}%</span>
              </div>
              <p className="mt-1 text-slate-700 dark:text-slate-200">{analysisProgress.stage}</p>
            </div>
          ) : null}
        </Surface>

        <Surface>
          <SectionTitle
            title={`Extracted Tiles (${previewTiles.length})`}
            subtitle={activeSlide ? `${activeSlide.metadata.widthPx ?? '—'}×${activeSlide.metadata.heightPx ?? '—'} px grid` : 'Select a slide'}
            action={
              <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setTileTab('sheet')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                    tileTab === 'sheet'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Contact Sheet
                </button>
                <button
                  type="button"
                  onClick={() => setTileTab('table')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                    tileTab === 'table'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Coordinates
                </button>
              </div>
            }
          />
          {!activeSlide || previewTiles.length === 0 ? (
            <p className="px-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No tile coordinates available for the active slide.
            </p>
          ) : tileTab === 'sheet' ? (
            <div className="p-5">
              <TileContactSheet slide={activeSlide} tiles={previewTiles} />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-5 py-2.5">Tile ID</th>
                    <th className="px-3 py-2.5 text-right">Origin (x, y)</th>
                    <th className="px-3 py-2.5 text-right">Size</th>
                    <th className="px-3 py-2.5 text-right">Overlap</th>
                    <th className="px-3 py-2.5 text-right">Tissue</th>
                    <th className="px-3 py-2.5 text-right">Count</th>
                    <th className="px-5 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                  {previewTiles.map((t) => (
                    <tr key={t.tileId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                        {t.tileId}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-300">
                        ({t.x}, {t.y})
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-300">
                        {t.width}×{t.height}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-300">
                        {t.overlapPx} px
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-300">
                        {t.tissueRatio !== null ? `${Math.round(t.tissueRatio * 100)}%` : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-300">
                        {t.rawInstanceCount ?? '—'}
                      </td>
                      <td className="px-5 py-2.5 font-sans capitalize text-slate-600 dark:text-slate-400">
                        {t.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      </div>

      <LiveTileStreamPanel
        slideId={activeSlide?.id ?? null}
        tileSize={tileSize}
        overlapPx={overlapPx}
        totalTiles={previewTiles.length}
        widthPx={activeSlide?.metadata.widthPx ?? null}
        heightPx={activeSlide?.metadata.heightPx ?? null}
      />
    </div>
  );
}
