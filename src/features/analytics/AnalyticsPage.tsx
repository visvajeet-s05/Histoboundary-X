import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useResearch } from '../../context/ResearchContext';
import { generateTileGrid } from '../../utils/geometry';
import {
  MetricReadout,
  PageHeader,
  SectionTitle,
  Surface,
} from '../../components/common/UI';
import {
  CalibrationReliabilityChart,
  MethodComparisonBarChart,
  RiskCoverageChart,
} from '../../components/charts/ScientificCharts';

const TILE_SIZES = [256, 384, 512] as const;
const OVERLAPS = [0, 32, 64, 96, 128] as const;

export function AnalyticsPage() {
  const { experiments, activeArtifacts, activeSlide, theme } = useResearch();
  const [selectedTileSize, setSelectedTileSize] = useState<number>(384);
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#334155' : '#E2E8F0';
  const tickColor = isDark ? '#94A3B8' : '#475569';
  const tooltipStyle = {
    fontSize: 11,
    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
    borderColor: isDark ? '#334155' : '#CBD5E1',
    color: isDark ? '#F1F5F9' : '#0F172A',
    borderRadius: 6,
  };

  const slideW = activeSlide?.metadata.widthPx ?? 1200;
  const slideH = activeSlide?.metadata.heightPx ?? 900;

  const seamBurdenRows = useMemo(() => {
    const slideArea = Math.max(1, slideW * slideH);
    return OVERLAPS.map((ov) => {
      const tiles = generateTileGrid(
        activeSlide?.id ?? 'default-roi',
        slideW,
        slideH,
        selectedTileSize,
        ov
      );
      const totalTilePixels = tiles.reduce((sum, t) => sum + t.width * t.height, 0);
      const redundancyPct = Math.max(0, ((totalTilePixels - slideArea) / slideArea) * 100);
      const maxCol = tiles.reduce((m, t) => Math.max(m, t.col), 0);
      const maxRow = tiles.reduce((m, t) => Math.max(m, t.row), 0);
      return {
        overlapLabel: `${ov} px`,
        overlapPx: ov,
        tileCount: tiles.length,
        redundancyPct: Number(redundancyPct.toFixed(1)),
        interiorSeamLengthPx: maxCol * slideH + maxRow * slideW,
      };
    });
  }, [activeSlide?.id, slideW, slideH, selectedTileSize]);

  const measuredComparisonData = useMemo(() => {
    return experiments
      .filter((e) => !e.isDemo && e.status === 'completed' && e.metrics !== null)
      .map((e) => ({
        method: e.config.methodId,
        ajiPlus: e.metrics?.ajiPlus ?? 0,
        pq: e.metrics?.panopticQuality ?? 0,
        seamBoundaryF1: e.metrics?.seamBoundaryFScore ?? 0,
      }));
  }, [experiments]);

  const areaHistogram = useMemo(() => {
    const inst = activeArtifacts.instances;
    if (inst.length === 0) return [];
    const buckets = [
      { label: '<100', min: 0, max: 100, count: 0 },
      { label: '100–250', min: 100, max: 250, count: 0 },
      { label: '250–450', min: 250, max: 450, count: 0 },
      { label: '450–700', min: 450, max: 700, count: 0 },
      { label: '700+', min: 700, max: Infinity, count: 0 },
    ];
    for (const item of inst) {
      const a = item.areaPx ?? 0;
      const b = buckets.find((bk) => a >= bk.min && a < bk.max) ?? buckets[buckets.length - 1];
      b.count += 1;
    }
    return buckets.map(({ label, count }) => ({ label: `${label} px²`, count }));
  }, [activeArtifacts.instances]);

  const reliabilityBreakdown = useMemo(() => {
    const inst = activeArtifacts.instances;
    return [
      { state: 'Reliable', count: inst.filter((i) => i.reliabilityState === 'reliable').length },
      { state: 'Uncertain', count: inst.filter((i) => i.reliabilityState === 'uncertain').length },
      { state: 'Rejected', count: inst.filter((i) => i.reliabilityState === 'rejected').length },
    ];
  }, [activeArtifacts.instances]);

  const liveStats = useMemo(() => {
    const inst = activeArtifacts.instances;
    if (inst.length === 0) return null;
    const meanArea = Math.round(inst.reduce((s, i) => s + (i.areaPx ?? 0), 0) / inst.length);
    const meanPerim = Math.round(inst.reduce((s, i) => s + (i.perimeterPx ?? 0), 0) / inst.length);
    const seamShared = inst.filter((i) => i.originTileIds.length > 1).length;
    return { count: inst.length, meanArea, meanPerim, seamShared };
  }, [activeArtifacts.instances]);

  return (
    <div className="mx-auto max-w-[1460px] space-y-5">
      <PageHeader
        title="Analytics"
        description={`${activeSlide ? activeSlide.displayName : 'No slide'} · ${slideW}×${slideH} px · ${activeArtifacts.instances.length} live nuclei · ${measuredComparisonData.length} labeled benchmarks`}
      />

      {liveStats ? (
        <Surface>
          <SectionTitle
            title="Live Active Slide Morphology"
            subtitle={`Measured from real H&E segmentation and Python reconciliation${activeArtifacts.durationMs ? ` (${activeArtifacts.durationMs} ms)` : ''}`}
          />
          <div className="grid grid-cols-2 divide-y divide-slate-200 border-b border-slate-100 sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800">
            <MetricReadout label="Global Nuclei" value={liveStats.count} />
            <MetricReadout label="Mean Area" value={`${liveStats.meanArea} px²`} />
            <MetricReadout label="Mean Perimeter" value={`${liveStats.meanPerim} px`} />
            <MetricReadout label="Cross-Tile Reconciled" value={liveStats.seamShared} />
          </div>
          <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-2">
            <div className="h-[210px]">
              <p className="mb-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Nucleus Area Distribution (px²)
              </p>
              <ResponsiveContainer width="100%" height="90%">
                <BarChart data={areaHistogram} margin={{ top: 4, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: tickColor }} />
                  <YAxis tick={{ fontSize: 10, fill: tickColor }} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="count" name="Nuclei" fill={isDark ? '#14B8A6' : '#0F766E'} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="h-[210px]">
              <p className="mb-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Reliability Screening Counts
              </p>
              <ResponsiveContainer width="100%" height="90%">
                <BarChart data={reliabilityBreakdown} margin={{ top: 4, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="state" tick={{ fontSize: 11, fill: tickColor }} />
                  <YAxis tick={{ fontSize: 10, fill: tickColor }} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="count" name="Instances" fill={isDark ? '#38BDF8' : '#0284C7'} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Surface>
      ) : null}

      {/* Seam-Burden Calculator */}
      <Surface>
        <SectionTitle
          title="Tiling Geometry & Seam Burden"
          subtitle={`Deterministic overhead for ${slideW}×${slideH} px`}
          action={
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              {TILE_SIZES.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setSelectedTileSize(sz)}
                  className={`rounded px-2.5 py-1 text-xs font-mono font-medium whitespace-nowrap ${
                    selectedTileSize === sz
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {sz} px
                </button>
              ))}
            </div>
          }
        />
        <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-3">
          <div className="h-[250px] lg:col-span-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={seamBurdenRows} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="overlapLabel" tick={{ fontSize: 11, fill: tickColor }} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: tickColor }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: tickColor }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11, color: tickColor }} />
                <Bar yAxisId="left" dataKey="tileCount" name="Tile count" fill={isDark ? '#14B8A6' : '#0F766E'} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="right" dataKey="redundancyPct" name="Overlap overhead (%)" fill={isDark ? '#38BDF8' : '#0284C7'} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <th className="px-2.5 py-2">Overlap</th>
                  <th className="px-2.5 py-2 text-right">Tiles</th>
                  <th className="px-2.5 py-2 text-right">Overhead</th>
                  <th className="px-2.5 py-2 text-right">Seam len</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono dark:divide-slate-800">
                {seamBurdenRows.map((row) => (
                  <tr key={row.overlapPx}>
                    <td className="px-2.5 py-2 text-slate-900 dark:text-slate-100">{row.overlapPx} px</td>
                    <td className="px-2.5 py-2 text-right text-slate-700 dark:text-slate-300">{row.tileCount}</td>
                    <td className="px-2.5 py-2 text-right text-slate-700 dark:text-slate-300">{row.redundancyPct.toFixed(1)}%</td>
                    <td className="px-2.5 py-2 text-right text-slate-700 dark:text-slate-300">
                      {row.interiorSeamLengthPx.toLocaleString()} px
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Surface>

      {/* Benchmark Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Surface className="p-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Method Comparison</h2>
          <p className="mt-0.5 mb-2 text-[11px] text-slate-500 dark:text-slate-400">AJI+ · PQ · Seam F1</p>
          <MethodComparisonBarChart data={measuredComparisonData} />
        </Surface>

        <Surface className="p-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Calibration Curve</h2>
          <p className="mt-0.5 mb-2 text-[11px] text-slate-500 dark:text-slate-400">Accuracy vs confidence</p>
          <CalibrationReliabilityChart bins={activeArtifacts.uncertainty?.calibrationBins ?? []} />
        </Surface>

        <Surface className="p-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Risk-Coverage</h2>
          <p className="mt-0.5 mb-2 text-[11px] text-slate-500 dark:text-slate-400">Error rate vs coverage</p>
          <RiskCoverageChart points={activeArtifacts.uncertainty?.riskCoverageCurve ?? []} />
        </Surface>
      </div>
    </div>
  );
}
