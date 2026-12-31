import React, { useRef } from 'react';
import { Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CalibrationBin, RiskCoveragePoint } from '../../types/research';
import { useResearch } from '../../context/ResearchContext';
import { EmptyState } from '../common/UI';

function useChartPalette() {
  const { theme } = useResearch();
  const isDark = theme === 'dark';
  return {
    isDark,
    grid: isDark ? '#334155' : '#E2E8F0',
    tick: isDark ? '#94A3B8' : '#334155',
    primaryBar: isDark ? '#E2E8F0' : '#0B1220',
    accent: isDark ? '#14B8A6' : '#0F766E',
    mutedBar: isDark ? '#64748B' : '#64748B',
    tooltipStyle: {
      backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
      border: `1px solid ${isDark ? '#334155' : '#CBD5E1'}`,
      color: isDark ? '#F1F5F9' : '#0F172A',
      borderRadius: 6,
      fontSize: 12,
    },
  };
}

function downloadSvgSnapshot(container: HTMLDivElement | null, filename: string) {
  if (!container) return;
  const svg = container.querySelector('svg');
  if (!svg) return;
  const serializer = new XMLSerializer();
  const source = serializer.serializeToString(svg);
  const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const SVG_BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800';

export function MethodComparisonBarChart({
  data,
}: {
  data: Array<{ method: string; ajiPlus: number; pq: number; seamBoundaryF1: number }>;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const palette = useChartPalette();
  if (data.length === 0) {
    return (
      <EmptyState
        title="No labeled benchmark metrics yet"
        description="Ground-truth AJI+, PQ, and Seam F1 require labeled masks (PanNuke, MoNuSeg, or CoNSeP) on an optional external PyTorch GPU server. Live H&E reconciliation metrics appear on Dashboard and Experiments."
      />
    );
  }
  return (
    <div ref={wrapRef} className="space-y-2">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => downloadSvgSnapshot(wrapRef.current, 'histoboundary-x-method-comparison.svg')}
          className={SVG_BUTTON_CLASS}
        >
          <Download className="h-3 w-3" />
          SVG
        </button>
      </div>
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 12, right: 16, left: 0, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} />
            <XAxis dataKey="method" tick={{ fontSize: 12, fill: palette.tick }} />
            <YAxis domain={[0, 1]} tick={{ fontSize: 12, fill: palette.tick }} />
            <Tooltip contentStyle={palette.tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: 12, color: palette.tick }} />
            <Bar dataKey="ajiPlus" name="AJI+" fill={palette.primaryBar} radius={[2, 2, 0, 0]} />
            <Bar dataKey="pq" name="Panoptic Quality" fill={palette.accent} radius={[2, 2, 0, 0]} />
            <Bar dataKey="seamBoundaryF1" name="Seam Boundary F1" fill={palette.mutedBar} radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function CalibrationReliabilityChart({ bins }: { bins: CalibrationBin[] }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const palette = useChartPalette();
  if (bins.length === 0) {
    return (
      <EmptyState
        title="Calibration curve unavailable"
        description="A reliability diagram and Expected Calibration Error (ECE) require a completed validation calibration run on the Python backend. Raw model confidences are never displayed as calibrated."
      />
    );
  }
  return (
    <div ref={wrapRef} className="space-y-2">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => downloadSvgSnapshot(wrapRef.current, 'histoboundary-x-calibration.svg')}
          className={SVG_BUTTON_CLASS}
        >
          <Download className="h-3 w-3" />
          SVG
        </button>
      </div>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={bins} margin={{ top: 12, right: 16, left: 0, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} />
            <XAxis dataKey="predictedConfidence" tick={{ fontSize: 12, fill: palette.tick }} />
            <YAxis domain={[0, 1]} tick={{ fontSize: 12, fill: palette.tick }} />
            <Tooltip contentStyle={palette.tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: 12, color: palette.tick }} />
            <Line
              type="monotone"
              dataKey="observedAccuracy"
              name="Observed Accuracy"
              stroke={palette.accent}
              strokeWidth={2}
              dot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function RiskCoverageChart({ points }: { points: RiskCoveragePoint[] }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const palette = useChartPalette();
  if (points.length === 0) {
    return (
      <EmptyState
        title="Risk-coverage curve unavailable"
        description="Selective prediction curves require held-out evaluation labels and abstention thresholds from the Python uncertainty module."
      />
    );
  }
  return (
    <div ref={wrapRef} className="space-y-2">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => downloadSvgSnapshot(wrapRef.current, 'histoboundary-x-risk-coverage.svg')}
          className={SVG_BUTTON_CLASS}
        >
          <Download className="h-3 w-3" />
          SVG
        </button>
      </div>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 12, right: 16, left: 0, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} />
            <XAxis dataKey="coverage" tick={{ fontSize: 12, fill: palette.tick }} />
            <YAxis tick={{ fontSize: 12, fill: palette.tick }} />
            <Tooltip contentStyle={palette.tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: 12, color: palette.tick }} />
            <Line
              type="monotone"
              dataKey="risk"
              name="Selective Risk"
              stroke={palette.primaryBar}
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
