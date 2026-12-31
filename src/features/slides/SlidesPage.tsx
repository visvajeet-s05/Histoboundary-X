import React, { useMemo, useRef, useState } from 'react';
import { Columns2, Download, Eye, FileCode2, FileWarning, GitMerge, LayoutGrid, List, Loader2, Play, Search, SlidersHorizontal, Trash2, Upload } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import {
  formatBytes,
  validateSlideFile,
} from '../../services/uploadService';
import { inspectWsiHeaderBuffer } from '../../services/wsiHeaderParser';
import type { Slide } from '../../types/research';
import { BatchExportDialog } from '../../components/modals/BatchExportDialog';
import { WsiHeaderInspector } from '../../components/modals/WsiHeaderInspector';
import {
  Button,
  EmptyState,
  InlineNotice,
  PageHeader,
  Surface,
} from '../../components/common/UI';

export function SlidesPage() {
  const {
    systemStatus,
    slides,
    datasets,
    activeSlideId,
    setActiveSlideId,
    setActiveModule,
    uploadSlideFile,
    deleteSlide,
    artifactSummaries,
    analyzingSlideId,
    runAnalysisForSlide,
    batchAnalyzing,
    batchProgress,
    runBatchAnalysis,
    tileSize,
    overlapPx,
    detectionThreshold,
  } = useResearch();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const headerInspectInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<'slides' | 'compare' | 'datasets'>('slides');
  const [batchExportOpen, setBatchExportOpen] = useState(false);
  const [inspectedSlide, setInspectedSlide] = useState<Slide | null>(null);
  const [viewLayout, setViewLayout] = useState<'grid' | 'table'>('grid');
  const [dragActive, setDragActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadedCalibrationSlideId, setUploadedCalibrationSlideId] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [datasetFilter, setDatasetFilter] = useState<'all' | 'installed' | 'not_installed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [organFilter, setOrganFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'size' | 'tissue'>('newest');

  const organs = useMemo(() => {
    const set = new Set<string>();
    slides.forEach((s) => {
      if (s.organ) set.add(s.organ);
    });
    return Array.from(set).sort();
  }, [slides]);

  const filteredSlides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = slides.filter((s) => {
      if (organFilter !== 'ALL' && (s.organ ?? '') !== organFilter) return false;
      if (!q) return true;
      return (
        s.displayName.toLowerCase().includes(q) ||
        s.filename.toLowerCase().includes(q) ||
        (s.organ?.toLowerCase().includes(q) ?? false) ||
        s.format.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.displayName.localeCompare(b.displayName);
      if (sortBy === 'size') return b.metadata.fileSizeBytes - a.metadata.fileSizeBytes;
      if (sortBy === 'tissue') {
        return (b.metadata.tissueCoverageRatio ?? -1) - (a.metadata.tissueCoverageRatio ?? -1);
      }
      return b.registeredAt.localeCompare(a.registeredAt);
    });
  }, [slides, searchQuery, organFilter, sortBy]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);
    setUploadStatus(null);

    const file = fileList[0];
    const validation = validateSlideFile(file, systemStatus.supportedFormats);
    if (!validation.valid) {
      setUploadError(validation.error);
      return;
    }

    setUploadPct(35);
    setUploadStatus(`Uploading ${file.name} to live workspace server…`);
    try {
      const ext = file.name.toLowerCase();
      if (
        ext.endsWith('.svs') ||
        ext.endsWith('.dcm') ||
        ext.endsWith('.dicom') ||
        ext.endsWith('.tif') ||
        ext.endsWith('.tiff') ||
        ext.endsWith('.btf')
      ) {
        // Parse header prefix immediately in browser so even multi-GB WSIs preview pyramid metadata
        try {
          const prefix = await file.slice(0, 2 * 1024 * 1024).arrayBuffer();
          const hdr = inspectWsiHeaderBuffer(prefix, file.name);
          if (hdr.headerParsed) {
            setUploadStatus(
              `Detected ${hdr.headerFormat} (${hdr.widthPx ?? '—'}×${hdr.heightPx ?? '—'} px, ${hdr.pyramidLevels ?? 0} pyramid level(s)). Uploading…`
            );
          }
        } catch {
          // Non-fatal; backend will report details if malformed
        }
      }
      const created = await uploadSlideFile(file);
      setUploadPct(100);
      setUploadedCalibrationSlideId(created.id);
      if (created.metadata.headerFormat === 'DICOM-PS3' || created.metadata.headerFormat === 'SVS') {
        setInspectedSlide(created);
        setUploadStatus(
          `Parsed ${created.metadata.headerFormat} "${created.displayName}" — ${created.metadata.pyramid?.length ?? 0} pyramid director${(created.metadata.pyramid?.length ?? 0) === 1 ? 'y' : 'ies'} extracted.`
        );
      } else {
        setUploadStatus(`Uploaded "${created.displayName}" (${created.format}). Starting live H&E analysis…`);
      }
      if (created.imageUrl) {
        void runAnalysisForSlide(created.id);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      window.setTimeout(() => setUploadPct(null), 400);
    }
  };

  const handleInspectLocalHeader = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);
    const file = fileList[0];
    try {
      const prefix = await file.slice(0, 4 * 1024 * 1024).arrayBuffer();
      const hdr = inspectWsiHeaderBuffer(prefix, file.name);
      const pseudoSlide: Slide = {
        id: `inspect-${Date.now()}`,
        filename: file.name,
        displayName: file.name.replace(/\.[^.]+$/, ''),
        datasetId: null,
        format: hdr.headerFormat === 'DICOM-PS3' ? 'DICOM' : hdr.headerFormat === 'SVS' ? 'SVS' : hdr.headerFormat === 'BIGTIFF' ? 'BIGTIFF' : 'TIFF',
        organ: null,
        stain: 'H&E',
        registeredAt: new Date().toISOString(),
        status: 'indexed',
        sourceType: 'local_upload',
        isDemo: false,
        imageUrl: null,
        thumbnailUrl: null,
        metadata: {
          widthPx: hdr.widthPx,
          heightPx: hdr.heightPx,
          micronsPerPixelX: hdr.micronsPerPixelX,
          micronsPerPixelY: hdr.micronsPerPixelY,
          magnification: hdr.magnification,
          pyramidLevels: hdr.pyramidLevels,
          colorSpace: hdr.colorSpace,
          vendor: hdr.vendor,
          sha256: null,
          fileSizeBytes: file.size,
          tissueCoverageRatio: null,
          headerFormat: hdr.headerFormat,
          headerParsed: hdr.headerParsed,
          pyramid: hdr.pyramid,
          svsHeader: hdr.svsHeader,
          dicomHeader: hdr.dicomHeader,
          warnings: hdr.warnings,
        },
        duplicateOfSlideId: null,
        availableLayers: {
          original: false,
          tissueMask: false,
          tileGrid: Boolean(hdr.widthPx && hdr.heightPx),
          rawPredictions: false,
          reconciledMasks: false,
          boundaryRefinement: false,
          uncertaintyMap: false,
        },
      };
      setInspectedSlide(pseudoSlide);
      setUploadStatus(`Inspected ${hdr.headerFormat} header prefix of "${file.name}" (no full upload required).`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to parse WSI header.');
    }
  };

  const filteredDatasets = datasets.filter((d) => {
    if (datasetFilter === 'installed') return d.installed;
    if (datasetFilter === 'not_installed') return !d.installed;
    return true;
  });

  return (
    <div className="mx-auto max-w-[1460px] space-y-5">
      <PageHeader
        title="Slides & Data"
        description={`${slides.length} slides · ${systemStatus.supportedFormats.join(' / ')}`}
        actions={
          <>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setTab('slides')}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium ${
                  tab === 'slides'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Slides ({slides.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('compare')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-3 py-1 text-xs font-medium ${
                  tab === 'compare'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Columns2 className="h-3 w-3" />
                Compare
              </button>
              <button
                type="button"
                onClick={() => setTab('datasets')}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium ${
                  tab === 'datasets'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Datasets ({datasets.length})
              </button>
            </div>
            <Button
              variant="secondary"
              disabled={batchAnalyzing || slides.filter((s) => Boolean(s.imageUrl)).length === 0}
              onClick={() => void runBatchAnalysis()}
            >
              {batchAnalyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {batchAnalyzing ? 'Analyzing…' : 'Analyze All'}
            </Button>
            <Button
              variant="secondary"
              disabled={slides.length === 0}
              onClick={() => setBatchExportOpen(true)}
            >
              <Download className="h-3.5 w-3.5" />
              Batch Export
            </Button>
            <input
              ref={headerInspectInputRef}
              type="file"
              accept=".svs,.tif,.tiff,.btf,.dcm,.dicom"
              onChange={(e) => {
                void handleInspectLocalHeader(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <Button variant="secondary" onClick={() => headerInspectInputRef.current?.click()}>
              <FileCode2 className="h-3.5 w-3.5" />
              Inspect SVS / DICOM
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".svs,.tif,.tiff,.btf,.ndpi,.dcm,.dicom,.png,.jpg,.jpeg"
              onChange={(e) => void handleFiles(e.target.files)}
              className="hidden"
            />
            <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" />
              Add Slide
            </Button>
          </>
        }
      />

      {/* Compact inline drop bar */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed px-4 py-3 text-xs transition-colors ${
          dragActive
            ? 'border-[#0F766E] bg-teal-50/50 dark:bg-teal-950/30'
            : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
        }`}
      >
        <div className="flex items-center gap-2.5 text-slate-600 dark:text-slate-400">
          <Upload className="h-4 w-4 text-slate-400" />
          <span>
            Drop PNG, JPEG, TIFF, BigTIFF, Aperio SVS, DICOM-PS3 (.dcm), or NDPI — auto-extracts pyramid headers &amp; runs live H&amp;E analysis
          </span>
        </div>
        <div className="flex items-center gap-2">
          {tab === 'slides' ? (
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewLayout('grid')}
                className={`rounded p-1.5 ${
                  viewLayout === 'grid'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
                aria-label="Gallery view"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewLayout('table')}
                className={`rounded p-1.5 ${
                  viewLayout === 'table'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
                aria-label="Table view"
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Compact search, organ filter & sort bar */}
      {tab === 'slides' && slides.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search slides, organs, formats..."
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          {organs.length > 0 ? (
            <select
              value={organFilter}
              onChange={(e) => setOrganFilter(e.target.value)}
              aria-label="Filter by organ"
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="ALL">All organs</option>
              {organs.map((org) => (
                <option key={org} value={org}>
                  {org}
                </option>
              ))}
            </select>
          ) : null}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort slides"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="newest">Sort: Newest</option>
            <option value="name">Sort: Name</option>
            <option value="size">Sort: File size</option>
            <option value="tissue">Sort: Tissue %</option>
          </select>
          <span className="ml-auto font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {filteredSlides.length} / {slides.length}
          </span>
        </div>
      ) : null}

      {uploadPct !== null ? (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-[#0F766E] transition-all" style={{ width: `${uploadPct}%` }} />
        </div>
      ) : null}

      {uploadError ? (
        <InlineNotice tone="red">
          <span className="inline-flex items-center gap-1.5">
            <FileWarning className="h-3.5 w-3.5 shrink-0" />
            {uploadError}
          </span>
        </InlineNotice>
      ) : null}

      {batchAnalyzing && batchProgress ? (
        <Surface className="border-teal-600/30 bg-teal-50/70 px-4 py-3 dark:border-teal-500/30 dark:bg-teal-950/40">
          <div className="flex items-center justify-between gap-3 text-xs text-teal-950 dark:text-teal-100">
            <span className="inline-flex items-center gap-2 font-medium">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700 dark:text-teal-400" />
              Batch analyzing {batchProgress.current}/{batchProgress.total}: {batchProgress.slideName}
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              {Math.round((batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-teal-200/70 dark:bg-teal-900/70">
            <div
              className="h-full bg-[#0F766E] transition-all duration-200 dark:bg-teal-400"
              style={{ width: `${Math.round((batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%` }}
            />
          </div>
        </Surface>
      ) : null}

      {uploadStatus ? <InlineNotice tone="teal">{uploadStatus}</InlineNotice> : null}

      {uploadedCalibrationSlideId ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
            <span>
              Using tile <strong className="font-mono tabular-nums">{tileSize}px</strong> (overlap{' '}
              <strong className="font-mono tabular-nums">{overlapPx}px</strong>) and threshold{' '}
              <strong className="font-mono tabular-nums">{detectionThreshold.toFixed(2)}</strong>. Run a 3-threshold
              sweep in Segmentation to calibrate stain sensitivity for this slide.
            </span>
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setActiveSlideId(uploadedCalibrationSlideId);
                setActiveModule('segmentation');
              }}
            >
              Open Calibration
            </Button>
            <button
              type="button"
              onClick={() => setUploadedCalibrationSlideId(null)}
              className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'slides' ? (
        filteredSlides.length === 0 ? (
          <EmptyState
            title={slides.length === 0 ? 'No slides registered' : 'No matching slides'}
            description={
              slides.length === 0
                ? 'Drop a PNG or JPEG H&E microscopy image above to register and analyze it live.'
                : 'Adjust your search query or organ filter.'
            }
            action={
              slides.length === 0 ? (
                <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
                  Select File
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearchQuery('');
                    setOrganFilter('ALL');
                  }}
                >
                  Clear Filters
                </Button>
              )
            }
          />
        ) : viewLayout === 'grid' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSlides.map((slide) => {
              const isActive = slide.id === activeSlideId;
              const sum = artifactSummaries[slide.id];
              const isAnalyzing = analyzingSlideId === slide.id;
              return (
                <Surface
                  key={slide.id}
                  className={`group overflow-hidden transition-colors ${
                    isActive
                      ? 'border-teal-600 ring-1 ring-teal-600/20'
                      : 'hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSlideId(slide.id);
                      setActiveModule('viewer');
                    }}
                    className="relative block h-44 w-full overflow-hidden bg-slate-950 text-left"
                  >
                    {slide.thumbnailUrl ? (
                      <img
                        src={slide.thumbnailUrl}
                        alt={slide.displayName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center font-mono text-xs text-slate-400">
                        {slide.format}
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3.5 pb-2.5 pt-8">
                      <p className="truncate text-sm font-medium text-white">{slide.displayName}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-200 tabular-nums">
                        {slide.metadata.widthPx && slide.metadata.heightPx
                          ? `${slide.metadata.widthPx}×${slide.metadata.heightPx} px`
                          : slide.format}
                        {slide.metadata.micronsPerPixelX ? ` · ${slide.metadata.micronsPerPixelX} µm/px` : ''}
                        {slide.organ ? ` · ${slide.organ}` : ''}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                    <span className="truncate font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {sum
                        ? `${sum.globalCount} nuclei · ${sum.duplicatesRemoved + sum.fragmentsReconciled} merged`
                        : `${formatBytes(slide.metadata.fileSizeBytes)}${
                            slide.metadata.tissueCoverageRatio !== null
                              ? ` · ${Math.round(slide.metadata.tissueCoverageRatio * 100)}% tissue`
                              : ''
                          }`}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isAnalyzing || !slide.imageUrl}
                        onClick={() => {
                          setActiveSlideId(slide.id);
                          void runAnalysisForSlide(slide.id);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-teal-600/30 bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-500/40 dark:bg-teal-950/60 dark:text-teal-300"
                      >
                        {isAnalyzing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                        {sum ? 'Re-run' : 'Analyze'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSlideId(slide.id);
                          setActiveModule('viewer');
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Eye className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectedSlide(slide)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        title="Inspect WSI Header & Pyramid Levels"
                        aria-label="Inspect WSI Header & Pyramid Levels"
                      >
                        <FileCode2 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSlideId(slide.id);
                          setActiveModule('reconciliation');
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        title="Reconciliation"
                      >
                        <GitMerge className="h-3 w-3" />
                      </button>
                      {slide.datasetId === 'uploaded' ? (
                        <button
                          type="button"
                          onClick={() => void deleteSlide(slide.id)}
                          className="inline-flex items-center rounded border border-slate-200 p-1 text-slate-400 hover:border-red-300 hover:text-red-600 dark:border-slate-700 dark:hover:text-red-400"
                          title="Delete uploaded slide"
                          aria-label="Delete uploaded slide"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </Surface>
              );
            })}
          </div>
        ) : (
          <Surface className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-4 py-2.5">Slide</th>
                    <th className="px-3 py-2.5">Format</th>
                    <th className="px-3 py-2.5 text-right">Dimensions</th>
                    <th className="px-3 py-2.5 text-right">MPP</th>
                    <th className="px-3 py-2.5 text-right">Size</th>
                    <th className="px-3 py-2.5">Source</th>
                    <th className="px-3 py-2.5">SHA-256</th>
                    <th className="px-4 py-2.5 text-right">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSlides.map((slide) => (
                    <tr
                      key={slide.id}
                      className={
                        slide.id === activeSlideId
                          ? 'bg-teal-50/40 dark:bg-teal-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-12 shrink-0 overflow-hidden rounded bg-slate-900">
                            {slide.thumbnailUrl ? (
                              <img
                                src={slide.thumbnailUrl}
                                alt={slide.displayName}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {slide.displayName}
                            </div>
                            <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {slide.filename}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                        {slide.format}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                        {slide.metadata.widthPx && slide.metadata.heightPx
                          ? `${slide.metadata.widthPx}×${slide.metadata.heightPx}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                        {slide.metadata.micronsPerPixelX ?? '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                        {formatBytes(slide.metadata.fileSizeBytes)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                        {slide.datasetId === 'uploaded' ? 'Uploaded' : 'Archive'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {slide.metadata.sha256 ? `${slide.metadata.sha256.slice(0, 10)}…` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setActiveSlideId(slide.id);
                            setActiveModule('viewer');
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>
        )
      ) : tab === 'compare' ? (
        <Surface className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Side-by-Side Slide Comparison Matrix
              </h2>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {slides.filter((s) => Boolean(artifactSummaries[s.id])).length} / {slides.length} slides analyzed
              </p>
            </div>
            <Button
              variant="secondary"
              disabled={batchAnalyzing || slides.filter((s) => Boolean(s.imageUrl)).length === 0}
              onClick={() => void runBatchAnalysis()}
            >
              {batchAnalyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              Refresh All
            </Button>
          </div>
          {slides.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Upload one or more slides to populate the comparison matrix.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-4 py-2.5">Slide</th>
                    <th className="px-3 py-2.5 text-right">Dimensions</th>
                    <th className="px-3 py-2.5 text-right">Tissue %</th>
                    <th className="px-3 py-2.5 text-right">Raw</th>
                    <th className="px-3 py-2.5 text-right">Global Nuclei</th>
                    <th className="px-3 py-2.5 text-right">Duplicates</th>
                    <th className="px-3 py-2.5 text-right">Fragments</th>
                    <th className="px-3 py-2.5 text-right">Flagged</th>
                    <th className="px-3 py-2.5 text-right">Runtime</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {slides.map((slide) => {
                    const sum = artifactSummaries[slide.id];
                    const isAnalyzing = analyzingSlideId === slide.id;
                    const flagged = sum ? sum.flaggedCount : 0;
                    return (
                      <tr
                        key={slide.id}
                        className={
                          slide.id === activeSlideId
                            ? 'bg-teal-50/40 dark:bg-teal-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <div className="h-9 w-12 shrink-0 overflow-hidden rounded bg-slate-900">
                              {slide.thumbnailUrl ? (
                                <img
                                  src={slide.thumbnailUrl}
                                  alt={slide.displayName}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : null}
                            </div>
                            <div className="min-w-0">
                              <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                                {slide.displayName}
                              </div>
                              <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {slide.organ ?? slide.format}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {slide.metadata.widthPx && slide.metadata.heightPx
                            ? `${slide.metadata.widthPx}×${slide.metadata.heightPx}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {slide.metadata.tissueCoverageRatio !== null
                            ? `${Math.round(slide.metadata.tissueCoverageRatio * 100)}%`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {sum ? sum.rawCount : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {sum ? sum.globalCount : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">
                          {sum ? sum.duplicatesRemoved : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                          {sum ? sum.fragmentsReconciled : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                          {sum ? flagged : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {sum ? `${sum.durationMs} ms` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isAnalyzing || !slide.imageUrl}
                              onClick={() => {
                                setActiveSlideId(slide.id);
                                void runAnalysisForSlide(slide.id);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-teal-600/30 bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-500/40 dark:bg-teal-950/60 dark:text-teal-300"
                            >
                              {isAnalyzing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                              {sum ? 'Re-run' : 'Analyze'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveSlideId(slide.id);
                                setActiveModule('viewer');
                              }}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Eye className="h-3 w-3" />
                              Open
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      ) : (
        <Surface>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Benchmark Datasets
            </h2>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
              {(['all', 'installed', 'not_installed'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDatasetFilter(key)}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                    datasetFilter === key
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {key === 'all' ? 'All' : key === 'installed' ? 'Installed' : 'Pending'}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-5 py-2.5">Dataset</th>
                  <th className="px-3 py-2.5">Format</th>
                  <th className="px-3 py-2.5">Annotations</th>
                  <th className="px-3 py-2.5">Splits</th>
                  <th className="px-5 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredDatasets.map((ds) => (
                  <tr key={ds.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {ds.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{ds.source}</div>
                    </td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-300">{ds.imageType}</td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {ds.annotationAvailability}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {ds.splits.join(' / ')}
                    </td>
                    <td className="px-5 py-3 font-medium text-slate-700 dark:text-slate-300">
                      {ds.status === 'demo_fixture' ? 'Reference' : ds.installed ? 'Installed' : 'Not installed'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      <BatchExportDialog open={batchExportOpen} onClose={() => setBatchExportOpen(false)} />
      {inspectedSlide ? (
        <WsiHeaderInspector slide={inspectedSlide} onClose={() => setInspectedSlide(null)} />
      ) : null}
    </div>
  );
}
