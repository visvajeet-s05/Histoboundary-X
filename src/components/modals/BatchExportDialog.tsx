import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, FileJson, Loader2, Network, X } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import type { ReliabilityState, SlideAnalysisArtifacts } from '../../types/research';
import {
  DEFAULT_BATCH_EXPORT_OPTIONS,
  countGraphEdges,
  serializeBatchCoco,
  serializeBatchGeoJson,
  serializeBatchGraphMl,
  type BatchExportFormat,
  type BatchExportOptions,
  type SlideReconciledBundle,
} from '../../utils/batchExport';
import { Button, InlineNotice } from '../common/UI';

interface BatchExportDialogProps {
  open: boolean;
  onClose: () => void;
}

const FORMAT_META: Array<{
  id: BatchExportFormat;
  label: string;
  ext: string;
  desc: string;
  exportFormat: 'GeoJSON' | 'COCO' | 'GraphML';
  mime: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'geojson',
    label: 'GeoJSON',
    ext: '.geojson',
    desc: 'QuPath & GIS-compatible polygon FeatureCollection with uncertainty metadata',
    exportFormat: 'GeoJSON',
    mime: 'application/geo+json',
    icon: FileJson,
  },
  {
    id: 'coco',
    label: 'COCO',
    ext: '.coco.json',
    desc: 'Standard instance segmentation JSON (images, annotations, bbox, categories)',
    exportFormat: 'COCO',
    mime: 'application/json',
    icon: FileJson,
  },
  {
    id: 'graphml',
    label: 'GraphML',
    ext: '.graphml',
    desc: 'XML cell-graph with nucleus nodes and optional spatial neighbor edges',
    exportFormat: 'GraphML',
    mime: 'application/xml;charset=utf-8',
    icon: Network,
  },
];

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function BatchExportDialog({ open, onClose }: BatchExportDialogProps) {
  const {
    slides,
    activeSlideId,
    activeArtifacts,
    artifactSummaries,
    addExportArtifact,
    pushToast,
  } = useResearch();

  const analyzedSlides = useMemo(
    () => slides.filter((s) => Boolean(artifactSummaries[s.id]?.globalCount)),
    [slides, artifactSummaries]
  );

  const [selectedFormats, setSelectedFormats] = useState<Record<BatchExportFormat, boolean>>({
    geojson: true,
    coco: true,
    graphml: true,
  });
  const [selectedSlideIds, setSelectedSlideIds] = useState<string[]>([]);
  const [options, setOptions] = useState<BatchExportOptions>(DEFAULT_BATCH_EXPORT_OPTIONS);
  const [exporting, setExporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorText(null);
      setProgressText(null);
      setSelectedSlideIds(
        analyzedSlides.length > 0 ? analyzedSlides.map((s) => s.id) : activeSlideId ? [activeSlideId] : []
      );
    }
  }, [open, analyzedSlides, activeSlideId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, exporting, onClose]);

  if (!open) return null;

  const activeFormats = (['geojson', 'coco', 'graphml'] as const).filter((f) => selectedFormats[f]);
  const estimatedInstances = selectedSlideIds.reduce(
    (sum, id) => sum + (artifactSummaries[id]?.globalCount ?? (id === activeSlideId ? activeArtifacts.instances.length : 0)),
    0
  );

  const toggleFormat = (fmt: BatchExportFormat) => {
    setSelectedFormats((prev) => ({ ...prev, [fmt]: !prev[fmt] }));
  };

  const toggleSlide = (id: string) => {
    setSelectedSlideIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleReliability = (state: ReliabilityState) => {
    setOptions((prev) => ({
      ...prev,
      includeReliabilityFilter: {
        ...prev.includeReliabilityFilter,
        [state]: !prev.includeReliabilityFilter[state],
      },
    }));
  };

  const handleRunExport = async () => {
    if (activeFormats.length === 0) {
      setErrorText('Select at least one export format (GeoJSON, COCO, or GraphML).');
      return;
    }
    if (selectedSlideIds.length === 0) {
      setErrorText('Select at least one reconciled slide to export.');
      return;
    }
    setExporting(true);
    setErrorText(null);

    try {
      const bundles: SlideReconciledBundle[] = [];
      for (let idx = 0; idx < selectedSlideIds.length; idx++) {
        const slideId = selectedSlideIds[idx];
        const slide = slides.find((s) => s.id === slideId);
        if (!slide) continue;
        setProgressText(`Loading slide ${idx + 1}/${selectedSlideIds.length}: ${slide.displayName}…`);

        let instances = slideId === activeSlideId ? activeArtifacts.instances : [];
        if (slideId !== activeSlideId || instances.length === 0) {
          const resp = await fetch(`/api/slides/${encodeURIComponent(slideId)}/artifacts`);
          if (resp.ok) {
            const payload = (await resp.json()) as SlideAnalysisArtifacts | null;
            if (payload && Array.isArray(payload.instances)) {
              instances = payload.instances;
            }
          }
        }
        if (instances.length > 0) {
          bundles.push({ slide, instances });
        }
      }

      if (bundles.length === 0) {
        setErrorText('None of the selected slides have reconciled nucleus instances yet. Run analysis first.');
        return;
      }

      const stamp = new Date().toISOString().slice(0, 10);
      const baseName =
        bundles.length === 1
          ? `${bundles[0].slide.id}-reconciled`
          : `histoboundary-x-batch-${bundles.length}slides-${stamp}`;
      const exportedFiles: string[] = [];
      let totalNodesExported = 0;
      let edgeCount = 0;

      for (const fmt of activeFormats) {
        const meta = FORMAT_META.find((m) => m.id === fmt)!;
        setProgressText(`Serializing ${meta.label} (${bundles.length} slides)…`);
        let content = '';
        if (fmt === 'geojson') {
          content = serializeBatchGeoJson(bundles, options);
        } else if (fmt === 'coco') {
          content = serializeBatchCoco(bundles, options);
        } else {
          edgeCount = countGraphEdges(bundles, options);
          content = serializeBatchGraphMl(bundles, options);
        }
        const filename = `${baseName}${meta.ext}`;
        triggerDownload(filename, content, meta.mime);
        exportedFiles.push(meta.label);

        totalNodesExported = bundles.reduce(
          (acc, b) =>
            acc +
            b.instances.filter((i) => options.includeReliabilityFilter[i.reliabilityState]).length,
          0
        );

        addExportArtifact({
          exportId: `exp-${fmt}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          experimentId: null,
          slideId: bundles.length === 1 ? bundles[0].slide.id : null,
          artifactType: fmt === 'geojson' ? 'geojson_polygons' : 'reconciled_masks',
          format: meta.exportFormat,
          status: 'completed',
          createdAt: new Date().toISOString(),
          fileSizeBytes: content.length,
          downloadUrl: null,
          isDemo: false,
        });
      }

      pushToast({
        title: `Batch exported ${exportedFiles.join(', ')}`,
        message: `${totalNodesExported} reconciled nuclei across ${bundles.length} slide${
          bundles.length === 1 ? '' : 's'
        }${edgeCount > 0 ? ` (${edgeCount} graph edges)` : ''}.`,
        tone: 'teal',
      });
      onClose();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Batch export failed.');
    } finally {
      setExporting(false);
      setProgressText(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-export-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!exporting) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2
              id="batch-export-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Batch Export Reconciled Instances
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Export global nuclei across one or more slides in GeoJSON, COCO, and GraphML formats.
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {errorText ? <InlineNotice tone="red">{errorText}</InlineNotice> : null}

          {/* Format selector */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                1. Output Formats
              </span>
              <button
                type="button"
                onClick={() => setSelectedFormats({ geojson: true, coco: true, graphml: true })}
                className="text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
              >
                Select all 3
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {FORMAT_META.map((fmt) => {
                const Icon = fmt.icon;
                const checked = selectedFormats[fmt.id];
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => toggleFormat(fmt.id)}
                    className={`flex flex-col items-start rounded-md border p-3 text-left transition-colors ${
                      checked
                        ? 'border-[#0F766E] bg-teal-50/60 dark:border-teal-500 dark:bg-teal-950/40'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                        <Icon className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                        {fmt.label}
                      </span>
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border ${
                          checked
                            ? 'border-[#0F766E] bg-[#0F766E] text-white dark:border-teal-500 dark:bg-teal-500'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {checked ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                      {fmt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slide selector */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                2. Slides ({selectedSlideIds.length} selected · ~{estimatedInstances} nuclei)
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedSlideIds(analyzedSlides.map((s) => s.id))}
                  className="font-medium text-teal-700 hover:underline dark:text-teal-400"
                >
                  All analyzed ({analyzedSlides.length})
                </button>
                {activeSlideId ? (
                  <button
                    type="button"
                    onClick={() => setSelectedSlideIds([activeSlideId])}
                    className="font-medium text-slate-600 hover:underline dark:text-slate-400"
                  >
                    Active only
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setSelectedSlideIds([])}
                  className="text-slate-500 hover:underline dark:text-slate-400"
                >
                  None
                </button>
              </div>
            </div>
            <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {slides.length === 0 ? (
                <p className="px-3 py-4 text-center text-slate-500 dark:text-slate-400">
                  No slides registered yet.
                </p>
              ) : (
                slides.map((slide) => {
                  const count =
                    artifactSummaries[slide.id]?.globalCount ??
                    (slide.id === activeSlideId ? activeArtifacts.instances.length : 0);
                  const checked = selectedSlideIds.includes(slide.id);
                  return (
                    <label
                      key={slide.id}
                      className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSlide(slide.id)}
                          className="h-3.5 w-3.5 rounded accent-[#0F766E]"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                            {slide.displayName}
                          </p>
                          <p className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {slide.metadata.widthPx ?? '—'}×{slide.metadata.heightPx ?? '—'} px · {slide.format}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                        {count > 0 ? `${count} nuclei` : 'Not analyzed'}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Options grid */}
          <div className="grid grid-cols-1 gap-4 rounded-md border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="space-y-2">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                Reliability Inclusion
              </p>
              <div className="flex flex-wrap gap-3">
                {(['reliable', 'uncertain', 'rejected'] as const).map((state) => (
                  <label key={state} className="inline-flex cursor-pointer items-center gap-1.5 capitalize text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={options.includeReliabilityFilter[state]}
                      onChange={() => toggleReliability(state)}
                      className="h-3.5 w-3.5 rounded accent-[#0F766E]"
                    />
                    {state}
                  </label>
                ))}
              </div>
              <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={options.useRefinedContours}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, useRefinedContours: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 rounded accent-[#0F766E]"
                />
                Prefer refined boundary contours
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={options.includeUncertainty}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, includeUncertainty: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 rounded accent-[#0F766E]"
                />
                Include uncertainty scores
              </label>
            </div>

            <div className="space-y-2.5">
              {selectedFormats.coco ? (
                <label className="block text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    COCO Category Taxonomy
                  </span>
                  <select
                    value={options.cocoTaxonomy}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        cocoTaxonomy: e.target.value as 'cell_class' | 'reliability',
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="cell_class">Cell Class (tumor, lymphocyte, stromal…)</option>
                    <option value="reliability">Reliability State (reliable, uncertain, rejected)</option>
                  </select>
                </label>
              ) : null}

              {selectedFormats.graphml ? (
                <div className="space-y-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={options.graphmlIncludeEdges}
                      onChange={(e) =>
                        setOptions((prev) => ({ ...prev, graphmlIncludeEdges: e.target.checked }))
                      }
                      className="h-3.5 w-3.5 rounded accent-[#0F766E]"
                    />
                    Build GraphML spatial neighbor edges
                  </label>
                  {options.graphmlIncludeEdges ? (
                    <label className="block text-slate-600 dark:text-slate-400">
                      <div className="flex justify-between font-mono text-[11px] tabular-nums">
                        <span>Max edge radius</span>
                        <span>{options.graphmlEdgeRadiusPx} px</span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={120}
                        step={4}
                        value={options.graphmlEdgeRadiusPx}
                        onChange={(e) =>
                          setOptions((prev) => ({
                            ...prev,
                            graphmlEdgeRadiusPx: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full accent-[#0F766E]"
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {progressText ? (
            <div className="flex items-center gap-2 rounded-md border border-teal-600/30 bg-teal-50 px-3 py-2 text-xs text-teal-900 dark:border-teal-500/30 dark:bg-teal-950/50 dark:text-teal-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>{progressText}</span>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/50">
          <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {activeFormats.length} format{activeFormats.length === 1 ? '' : 's'} · {selectedSlideIds.length}{' '}
            slide{selectedSlideIds.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" disabled={exporting} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={exporting || activeFormats.length === 0 || selectedSlideIds.length === 0}
              onClick={() => void handleRunExport()}
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              {exporting ? 'Exporting…' : `Export ${activeFormats.length > 0 ? activeFormats.map((f) => f.toUpperCase()).join(' + ') : 'Bundle'}`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
