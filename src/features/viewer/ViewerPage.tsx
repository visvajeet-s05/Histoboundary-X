import React, { useMemo, useState } from 'react';
import { Columns2, Crosshair, Download, Layers, Loader2, MapPin, Merge, PenTool, Play, Redo2, RotateCcw, Scissors, Trash2, Undo2 } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import { generateTileGrid } from '../../utils/geometry';
import type { ImageFilters, NucleusCellClass, NucleusInstance, Point2D, StainChannel, ViewerViewport } from '../../types/research';
import {
  Button,
  DecisionLabel,
  EmptyState,
  PageHeader,
  ReliabilityLabel,
  Surface,
  formatNum,
} from '../../components/common/UI';
import {
  SlideCanvasViewer,
  type ViewerLayers,
} from '../../components/viewers/SlideCanvasViewer';
import { OpenSeadragonViewer } from '../../components/viewers/OpenSeadragonViewer';

const LAYER_LABELS: Array<{ key: keyof ViewerLayers; label: string }> = [
  { key: 'original', label: 'Original H&E' },
  { key: 'tissueMask', label: 'Tissue mask' },
  { key: 'tileGrid', label: 'Tile grid & seams' },
  { key: 'rawPredictions', label: 'Raw tile masks' },
  { key: 'reconciledMasks', label: 'Reconciled masks' },
  { key: 'boundaryRefinement', label: 'Refined borders' },
  { key: 'uncertaintyMap', label: 'Uncertainty heatmap' },
];

const DEFAULT_FILTERS: ImageFilters = { brightness: 100, contrast: 100, saturation: 100 };

export function ViewerPage() {
  const {
    slides,
    activeSlide,
    setActiveSlideId,
    activeArtifacts,
    tileSize,
    setTileSize,
    overlapPx,
    setOverlapPx,
    selectedInstanceId,
    setSelectedInstanceId,
    setActiveModule,
    activeRoi,
    setActiveRoi,
    annotations,
    addAnnotation,
    deleteAnnotation,
    bookmarks,
    addBookmark,
    deleteBookmark,
    stainChannel,
    setStainChannel,
    stainBlend,
    setStainBlend,
    analyzingSlideId,
    analysisProgress,
    runAnalysisForSlide,
    editHistoryBySlide,
    updateSlideInstances,
    undoSlideEdit,
    redoSlideEdit,
  } = useResearch();

  const [layers, setLayers] = useState<ViewerLayers>({
    original: true,
    tissueMask: false,
    tileGrid: true,
    rawPredictions: false,
    reconciledMasks: true,
    boundaryRefinement: true,
    uncertaintyMap: false,
  });
  const [overlayOpacity, setOverlayOpacity] = useState(0.75);
  const [imageFilters, setImageFilters] = useState<ImageFilters>(DEFAULT_FILTERS);
  const [splitMode, setSplitMode] = useState(false);
  const [dualMode, setDualMode] = useState(false);
  const [osdMode, setOsdMode] = useState(false);
  const [syncedViewport, setSyncedViewport] = useState<ViewerViewport | null>(null);
  const [showMinimap, setShowMinimap] = useState(true);
  const [railTab, setRailTab] = useState<'layers' | 'inspector' | 'tiles' | 'pins'>('layers');
  const [focusTarget, setFocusTarget] = useState<{
    x: number;
    y: number;
    zoom?: number;
    nonce: number;
  } | null>(null);
  const [hotspotIdx, setHotspotIdx] = useState(0);

  const slideAnnotations = useMemo(
    () => (activeSlide ? annotations.filter((a) => a.slideId === activeSlide.id) : []),
    [annotations, activeSlide]
  );

  const slideBookmarks = useMemo(
    () => (activeSlide ? bookmarks.filter((b) => b.slideId === activeSlide.id) : []),
    [bookmarks, activeSlide]
  );

  const uncertainHotspots = useMemo(
    () =>
      activeArtifacts.instances.filter(
        (i) => i.reliabilityState === 'uncertain' || i.reliabilityState === 'rejected'
      ),
    [activeArtifacts.instances]
  );

  const displayTiles = useMemo(() => {
    if (!activeSlide) return [];
    if (activeArtifacts.tiles.length > 0) return activeArtifacts.tiles;
    if (activeSlide.metadata.widthPx && activeSlide.metadata.heightPx) {
      return generateTileGrid(
        activeSlide.id,
        activeSlide.metadata.widthPx,
        activeSlide.metadata.heightPx,
        tileSize,
        overlapPx
      );
    }
    return [];
  }, [activeSlide, activeArtifacts.tiles, tileSize, overlapPx]);

  const selectedInstance: NucleusInstance | null = useMemo(() => {
    if (!selectedInstanceId) return null;
    return (
      activeArtifacts.instances.find(
        (i) => i.globalInstanceId === selectedInstanceId || i.localInstanceId === selectedInstanceId
      ) ?? null
    );
  }, [activeArtifacts.instances, selectedInstanceId]);

  const handleJumpNextHotspot = () => {
    if (uncertainHotspots.length === 0) return;
    const target = uncertainHotspots[hotspotIdx % uncertainHotspots.length];
    setSelectedInstanceId(target.globalInstanceId ?? target.localInstanceId);
    setRailTab('inspector');
    setFocusTarget({
      x: target.centroid.x,
      y: target.centroid.y,
      zoom: 2.3,
      nonce: Date.now(),
    });
    setHotspotIdx((prev) => prev + 1);
  };

  const handleAddAnnotation = (points: Point2D[]) => {
    if (!activeSlide) return;
    addAnnotation({
      id: `ann-${Date.now()}`,
      slideId: activeSlide.id,
      label: `Contour #${slideAnnotations.length + 1}`,
      points,
      createdAt: new Date().toISOString(),
    });
    setRailTab('pins');
  };

  const handleAddBookmark = (x: number, y: number) => {
    if (!activeSlide) return;
    addBookmark({
      id: `pin-${Date.now()}`,
      slideId: activeSlide.id,
      x,
      y,
      note: `Pin #${slideBookmarks.length + 1} (${x}, ${y})`,
      createdAt: new Date().toISOString(),
    });
    setRailTab('pins');
  };

  const slideHistory = activeSlide ? editHistoryBySlide[activeSlide.id] : undefined;

  const makeEllipseContour = (cx: number, cy: number, rx: number, ry: number, segs = 12): Point2D[] =>
    Array.from({ length: segs }, (_, idx) => {
      const a = (idx / segs) * Math.PI * 2;
      return { x: Math.round((cx + Math.cos(a) * rx) * 10) / 10, y: Math.round((cy + Math.sin(a) * ry) * 10) / 10 };
    });

  const handleAddNucleus = (x: number, y: number) => {
    if (!activeSlide || activeArtifacts.instances.length === 0) return;
    const id = `M-${String(Date.now()).slice(-5)}`;
    const contour = makeEllipseContour(x, y, 10, 8.5);
    const added: NucleusInstance = {
      globalInstanceId: id,
      localInstanceId: id,
      originTileIds: ['MANUAL'],
      slideId: activeSlide.id,
      centroid: { x, y },
      rawContour: contour,
      refinedContour: contour,
      areaPx: Math.round(Math.PI * 10 * 8.5),
      refinedAreaPx: Math.round(Math.PI * 10 * 8.5),
      perimeterPx: Math.round(2 * Math.PI * Math.sqrt((100 + 72.25) / 2)),
      refinedPerimeterPx: Math.round(2 * Math.PI * Math.sqrt((100 + 72.25) / 2)),
      circularity: 0.94,
      crossesTileSeam: false,
      isDuplicateFragment: false,
      matchingStatus: 'singleton',
      reliabilityState: 'reliable',
      segmentationUncertainty: 0,
      instanceUncertainty: 0,
      associationUncertainty: 0,
      boundaryUncertainty: 0,
      reconciliationHistory: [`Manually added at (${x}, ${y})`],
      cellClass: 'unclassified',
      isManualEdit: true,
      isDemo: false,
    };
    setSelectedInstanceId(id);
    setRailTab('inspector');
    void updateSlideInstances(
      activeSlide.id,
      [added, ...activeArtifacts.instances],
      'add',
      `Added nucleus ${id} at (${x}, ${y})`
    );
  };

  const handleDeleteSelected = () => {
    if (!activeSlide || !selectedInstance) return;
    const key = selectedInstance.globalInstanceId ?? selectedInstance.localInstanceId;
    const next = activeArtifacts.instances.filter(
      (i) => (i.globalInstanceId ?? i.localInstanceId) !== key
    );
    setSelectedInstanceId(null);
    void updateSlideInstances(activeSlide.id, next, 'delete', `Deleted nucleus ${key}`);
  };

  const handleSplitSelected = () => {
    if (!activeSlide || !selectedInstance) return;
    const key = selectedInstance.globalInstanceId ?? selectedInstance.localInstanceId;
    const r = Math.max(6, Math.sqrt(Math.max(40, selectedInstance.areaPx) / Math.PI));
    const offset = r * 0.55;
    const idA = `${key}a`;
    const idB = `${key}b`;
    const halfArea = Math.round(selectedInstance.areaPx * 0.5);
    const makeDaughter = (id: string, dx: number): NucleusInstance => {
      const cx = Math.round((selectedInstance.centroid.x + dx) * 10) / 10;
      const cy = selectedInstance.centroid.y;
      const contour = makeEllipseContour(cx, cy, r * 0.68, r * 0.62);
      return {
        ...selectedInstance,
        globalInstanceId: id,
        localInstanceId: id,
        centroid: { x: cx, y: cy },
        rawContour: contour,
        refinedContour: contour,
        areaPx: halfArea,
        refinedAreaPx: halfArea,
        isManualEdit: true,
        reconciliationHistory: [...selectedInstance.reconciliationHistory, `Split from ${key}`],
      };
    };
    const next = activeArtifacts.instances.flatMap((i) =>
      (i.globalInstanceId ?? i.localInstanceId) === key
        ? [makeDaughter(idA, -offset), makeDaughter(idB, offset)]
        : [i]
    );
    setSelectedInstanceId(idA);
    void updateSlideInstances(activeSlide.id, next, 'split', `Split ${key} into ${idA} and ${idB}`);
  };

  const handleMergeNearest = () => {
    if (!activeSlide || !selectedInstance || activeArtifacts.instances.length < 2) return;
    const key = selectedInstance.globalInstanceId ?? selectedInstance.localInstanceId;
    let nearest: NucleusInstance | null = null;
    let bestD = Infinity;
    for (const cand of activeArtifacts.instances) {
      const ck = cand.globalInstanceId ?? cand.localInstanceId;
      if (ck === key) continue;
      const d = Math.hypot(
        cand.centroid.x - selectedInstance.centroid.x,
        cand.centroid.y - selectedInstance.centroid.y
      );
      if (d < bestD) {
        bestD = d;
        nearest = cand;
      }
    }
    if (!nearest) return;
    const nKey = nearest.globalInstanceId ?? nearest.localInstanceId;
    const cx = Math.round(((selectedInstance.centroid.x + nearest.centroid.x) / 2) * 10) / 10;
    const cy = Math.round(((selectedInstance.centroid.y + nearest.centroid.y) / 2) * 10) / 10;
    const mergedArea = Math.round(selectedInstance.areaPx + nearest.areaPx);
    const rx = Math.max(8, Math.sqrt(mergedArea / Math.PI) * 1.15);
    const ry = Math.max(7, Math.sqrt(mergedArea / Math.PI) * 0.9);
    const contour = makeEllipseContour(cx, cy, rx, ry, 14);
    const merged: NucleusInstance = {
      ...selectedInstance,
      centroid: { x: cx, y: cy },
      rawContour: contour,
      refinedContour: contour,
      areaPx: mergedArea,
      refinedAreaPx: mergedArea,
      originTileIds: Array.from(new Set([...selectedInstance.originTileIds, ...nearest.originTileIds])),
      isManualEdit: true,
      reconciliationHistory: [...selectedInstance.reconciliationHistory, `Merged with ${nKey}`],
    };
    const next = activeArtifacts.instances
      .filter((i) => (i.globalInstanceId ?? i.localInstanceId) !== nKey)
      .map((i) => ((i.globalInstanceId ?? i.localInstanceId) === key ? merged : i));
    void updateSlideInstances(activeSlide.id, next, 'merge', `Merged ${key} with ${nKey}`);
  };

  const handleClassifySelected = (cellClass: NucleusCellClass) => {
    if (!activeSlide || !selectedInstance) return;
    const key = selectedInstance.globalInstanceId ?? selectedInstance.localInstanceId;
    const next = activeArtifacts.instances.map((i) =>
      (i.globalInstanceId ?? i.localInstanceId) === key
        ? { ...i, cellClass, isManualEdit: true }
        : i
    );
    void updateSlideInstances(activeSlide.id, next, 'classify', `Classified ${key} as ${cellClass}`);
  };

  const handleExportRoi = () => {
    if (!activeRoi) return;
    const blob = new Blob([JSON.stringify(activeRoi, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeRoi.slideId}-roi.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAnnotationsGeoJson = () => {
    if (!activeSlide || slideAnnotations.length === 0) return;
    const fc = {
      type: 'FeatureCollection',
      features: slideAnnotations.map((ann) => ({
        type: 'Feature',
        id: ann.id,
        properties: { name: ann.label, slideId: ann.slideId, createdAt: ann.createdAt },
        geometry: {
          type: 'Polygon',
          coordinates: [[...ann.points.map((p) => [p.x, p.y]), [ann.points[0].x, ann.points[0].y]]],
        },
      })),
    };
    const blob = new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSlide.id}-annotations.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!activeSlide) {
    return (
      <div className="mx-auto max-w-[1460px] space-y-5">
        <PageHeader title="Slide Viewer" description="No active slide selected" />
        <EmptyState
          title="No slide selected"
          description="Select or upload an H&E slide in Slides & Data to open the microscope viewer."
          action={
            <Button variant="primary" onClick={() => setActiveModule('slides')}>
              Open Slides & Data
            </Button>
          }
        />
      </div>
    );
  }

  const handleToggleDual = () => {
    setDualMode((prev) => {
      if (!prev) {
        setSyncedViewport(null);
      }
      return !prev;
    });
    setSplitMode(false);
  };

  return (
    <div className="mx-auto max-w-[1560px] space-y-3.5">
      <PageHeader
        title={activeSlide.displayName}
        description={`${activeSlide.format} · ${
          activeSlide.metadata.widthPx && activeSlide.metadata.heightPx
            ? `${activeSlide.metadata.widthPx}×${activeSlide.metadata.heightPx} px`
            : 'Dimensions pending'
        }${activeSlide.metadata.micronsPerPixelX ? ` · ${activeSlide.metadata.micronsPerPixelX} µm/px` : ''} · ${displayTiles.length} tiles${
          activeArtifacts.reconciliation
            ? ` · ${activeArtifacts.reconciliation.totalGlobalInstances} nuclei`
            : ''
        }${activeArtifacts.durationMs ? ` · ${activeArtifacts.durationMs} ms` : ''}`}
        actions={
          <>
            <Button
              variant="primary"
              disabled={analyzingSlideId === activeSlide.id || !activeSlide.imageUrl}
              onClick={() => void runAnalysisForSlide(activeSlide.id)}
            >
              {analyzingSlideId === activeSlide.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {analyzingSlideId === activeSlide.id
                ? `${analysisProgress?.progressPct ?? 0}%`
                : activeArtifacts.instances.length > 0
                ? 'Re-analyze'
                : 'Analyze Live'}
            </Button>
            {uncertainHotspots.length > 0 ? (
              <Button variant="secondary" onClick={handleJumpNextHotspot}>
                <Crosshair className="h-3.5 w-3.5" />
                Flagged ({uncertainHotspots.length})
              </Button>
            ) : null}
            <Button
              variant={osdMode ? 'primary' : 'secondary'}
              onClick={() => {
                setOsdMode((v) => !v);
                setDualMode(false);
                setSplitMode(false);
              }}
            >
              <Layers className="h-3.5 w-3.5" />
              {osdMode ? 'Exit OSD' : 'Pyramid (OSD)'}
            </Button>
            <Button
              variant={splitMode ? 'primary' : 'secondary'}
              onClick={() => {
                setSplitMode((v) => !v);
                setDualMode(false);
                setOsdMode(false);
              }}
            >
              <Columns2 className="h-3.5 w-3.5" />
              {splitMode ? 'Exit split' : 'Curtain'}
            </Button>
            <Button variant={dualMode ? 'primary' : 'secondary'} onClick={() => { setOsdMode(false); handleToggleDual(); }}>
              {dualMode ? 'Single' : 'Dual sync'}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_312px]">
        <div className="space-y-2.5">
          {osdMode ? (
            <OpenSeadragonViewer
              slide={activeSlide}
              heightClass="h-[calc(100vh-245px)] min-h-[480px]"
            />
          ) : dualMode ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  Raw tile predictions (synced)
                </p>
                <SlideCanvasViewer
                  slide={activeSlide}
                  tiles={displayTiles}
                  instances={activeArtifacts.instances}
                  layers={{
                    ...layers,
                    rawPredictions: true,
                    reconciledMasks: false,
                    boundaryRefinement: false,
                  }}
                  overlayOpacity={overlayOpacity}
                  imageFilters={imageFilters}
                  selectedInstanceId={selectedInstanceId}
                  onSelectInstance={(inst) => {
                    setSelectedInstanceId(inst ? inst.globalInstanceId ?? inst.localInstanceId : null);
                    if (inst) setRailTab('inspector');
                  }}
                  viewport={syncedViewport}
                  onViewportChange={setSyncedViewport}
                  focusTarget={focusTarget}
                  annotations={slideAnnotations}
                  bookmarks={slideBookmarks}
                  stainChannel={stainChannel}
                  heightClass="h-[calc(100vh-275px)] min-h-[440px]"
                />
              </div>
              <div className="space-y-1">
                <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  Reconciled & refined (synced)
                </p>
                <SlideCanvasViewer
                  slide={activeSlide}
                  tiles={displayTiles}
                  instances={activeArtifacts.instances}
                  layers={{
                    ...layers,
                    rawPredictions: false,
                    reconciledMasks: true,
                    boundaryRefinement: true,
                  }}
                  overlayOpacity={overlayOpacity}
                  imageFilters={imageFilters}
                  selectedInstanceId={selectedInstanceId}
                  onSelectInstance={(inst) => {
                    setSelectedInstanceId(inst ? inst.globalInstanceId ?? inst.localInstanceId : null);
                    if (inst) setRailTab('inspector');
                  }}
                  viewport={syncedViewport}
                  onViewportChange={setSyncedViewport}
                  focusTarget={focusTarget}
                  showMinimap={showMinimap}
                  annotations={slideAnnotations}
                  bookmarks={slideBookmarks}
                  stainChannel={stainChannel}
                  heightClass="h-[calc(100vh-275px)] min-h-[440px]"
                />
              </div>
            </div>
          ) : (
            <SlideCanvasViewer
              slide={activeSlide}
              tiles={displayTiles}
              instances={activeArtifacts.instances}
              layers={layers}
              overlayOpacity={overlayOpacity}
              imageFilters={imageFilters}
              selectedInstanceId={selectedInstanceId}
              onSelectInstance={(inst) => {
                setSelectedInstanceId(inst ? inst.globalInstanceId ?? inst.localInstanceId : null);
                if (inst) setRailTab('inspector');
              }}
              splitMode={splitMode}
              showMinimap={showMinimap}
              roi={activeRoi}
              onRoiChange={setActiveRoi}
              focusTarget={focusTarget}
              annotations={slideAnnotations}
              onAddAnnotation={handleAddAnnotation}
              bookmarks={slideBookmarks}
              onAddBookmark={handleAddBookmark}
              enableMicroscopeTools
              stainChannel={stainChannel}
              stainBlend={stainBlend}
              onAddNucleus={activeArtifacts.instances.length > 0 ? handleAddNucleus : undefined}
              heightClass="h-[calc(100vh-260px)] min-h-[480px]"
            />
          )}

          {/* Legend & minimap toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-xs border border-teal-600" />
                Seam grid
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-xs bg-emerald-600/80" />
                Reliable
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-xs bg-amber-500/85" />
                Uncertain
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-xs bg-red-600/85" />
                Rejected
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-xs bg-pink-500/85" />
                Manual contour
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {activeSlide && (slideHistory?.undoDepth || slideHistory?.redoDepth) ? (
                <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1 py-0.5 dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    disabled={!slideHistory?.undoDepth}
                    onClick={() => void undoSlideEdit(activeSlide.id)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-slate-100 disabled:opacity-35 dark:hover:bg-slate-700"
                    title="Undo nucleus edit"
                  >
                    <Undo2 className="h-3 w-3" />
                    {slideHistory?.undoDepth ?? 0}
                  </button>
                  <button
                    type="button"
                    disabled={!slideHistory?.redoDepth}
                    onClick={() => void redoSlideEdit(activeSlide.id)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-slate-100 disabled:opacity-35 dark:hover:bg-slate-700"
                    title="Redo nucleus edit"
                  >
                    <Redo2 className="h-3 w-3" />
                    {slideHistory?.redoDepth ?? 0}
                  </button>
                </div>
              ) : null}
              <div className="flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                {([
                  { id: 'he', label: 'H&E' },
                  { id: 'hematoxylin', label: 'Hematoxylin' },
                  { id: 'eosin', label: 'Eosin' },
                ] as Array<{ id: StainChannel; label: string }>).map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setStainChannel(ch.id)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      stainChannel === ch.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
              {stainChannel === 'he' ? (
                <label className="hidden items-center gap-1.5 text-[10px] font-mono sm:flex" title="Blend Hematoxylin (0) ↔ Eosin (100)">
                  <span>H</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={stainBlend}
                    onChange={(e) => setStainBlend(Number(e.target.value))}
                    className="w-16"
                  />
                  <span>E</span>
                </label>
              ) : null}
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={showMinimap}
                  onChange={(e) => setShowMinimap(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0F766E]"
                />
                Minimap
              </label>
            </div>
          </div>

          {/* Floating slide thumbnail strip for rapid case switching */}
          {slides.length > 1 ? (
            <div className="flex items-center gap-2 overflow-x-auto rounded-md border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
              {slides.map((s) => {
                const active = s.id === activeSlide.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setActiveSlideId(s.id);
                      setSyncedViewport(null);
                    }}
                    className={`group flex shrink-0 items-center gap-2 rounded border px-2 py-1 text-left transition-colors ${
                      active
                        ? 'border-[#0F766E] bg-teal-50/70 dark:bg-teal-950/50'
                        : 'border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="h-8 w-10 shrink-0 overflow-hidden rounded-xs bg-slate-900">
                      {s.thumbnailUrl ? (
                        <img
                          src={s.thumbnailUrl}
                          alt={s.displayName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center font-mono text-[9px] text-slate-400">
                          {s.format}
                        </div>
                      )}
                    </div>
                    <div className="max-w-[130px]">
                      <p className="truncate text-[11px] font-medium text-slate-900 dark:text-slate-100">
                        {s.displayName}
                      </p>
                      <p className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {s.format}
                        {s.organ ? ` · ${s.organ}` : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Compact Tabbed Right Inspector */}
        <Surface className="flex h-fit flex-col overflow-hidden">
          <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50 text-[11px] font-medium dark:border-slate-800 dark:bg-slate-950/60">
            {([
              { id: 'layers', label: 'Layers' },
              { id: 'inspector', label: 'Inspect' },
              { id: 'tiles', label: `Tiles` },
              { id: 'pins', label: `Pins (${slideBookmarks.length + slideAnnotations.length})` },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setRailTab(t.id)}
                className={`py-2.5 text-center whitespace-nowrap transition-colors ${
                  railTab === t.id
                    ? 'border-b-2 border-[#0F766E] bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4 text-xs">
            {railTab === 'layers' ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  {LAYER_LABELS.map(({ key, label }) => {
                    const available = activeSlide.availableLayers[key];
                    return (
                      <label
                        key={key}
                        className={`flex cursor-pointer items-center justify-between gap-2 ${
                          available ? 'text-slate-800 dark:text-slate-200' : 'opacity-45'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={available && layers[key]}
                            disabled={!available}
                            onChange={(e) =>
                              setLayers((prev) => ({ ...prev, [key]: e.target.checked }))
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0F766E]"
                          />
                          {label}
                        </span>
                        {!available ? (
                          <span className="font-mono text-[10px] text-slate-400">n/a</span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>

                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>Overlay opacity</span>
                    <span className="font-mono tabular-nums">{Math.round(overlayOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={overlayOpacity}
                    onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                    className="mt-1.5 w-full"
                  />
                </div>

                {/* H&E brightness / contrast / saturation stain controls */}
                <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      H&E Display
                    </span>
                    <button
                      type="button"
                      onClick={() => setImageFilters(DEFAULT_FILTERS)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  </div>
                  {([
                    { key: 'brightness', label: 'Brightness', min: 60, max: 150 },
                    { key: 'contrast', label: 'Contrast', min: 60, max: 170 },
                    { key: 'saturation', label: 'Saturation', min: 40, max: 180 },
                  ] as const).map((ctrl) => (
                    <div key={ctrl.key}>
                      <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{ctrl.label}</span>
                        <span className="font-mono tabular-nums">{imageFilters[ctrl.key]}%</span>
                      </div>
                      <input
                        type="range"
                        min={ctrl.min}
                        max={ctrl.max}
                        step={5}
                        value={imageFilters[ctrl.key]}
                        onChange={(e) =>
                          setImageFilters((prev) => ({
                            ...prev,
                            [ctrl.key]: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full"
                      />
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <label className="text-slate-600 dark:text-slate-400">
                    <span className="block text-[11px] font-medium">Tile px</span>
                    <select
                      value={tileSize}
                      onChange={(e) => setTileSize(Number(e.target.value))}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value={256}>256</option>
                      <option value={384}>384</option>
                      <option value={448}>448</option>
                      <option value={512}>512</option>
                    </select>
                  </label>
                  <label className="text-slate-600 dark:text-slate-400">
                    <span className="block text-[11px] font-medium">Overlap px</span>
                    <select
                      value={overlapPx}
                      onChange={(e) => setOverlapPx(Number(e.target.value))}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value={0}>0</option>
                      <option value={32}>32</option>
                      <option value={64}>64</option>
                      <option value={96}>96</option>
                    </select>
                  </label>
                </div>

                {activeRoi ? (
                  <div className="rounded border border-teal-200 bg-teal-50/50 p-3 dark:border-teal-800 dark:bg-teal-950/40">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-teal-950 dark:text-teal-200">ROI Box</span>
                      <button
                        type="button"
                        onClick={() => setActiveRoi(null)}
                        className="text-teal-700 hover:text-red-700 dark:text-teal-400"
                        aria-label="Clear ROI"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-teal-900 tabular-nums dark:text-teal-200">
                      ({activeRoi.x}, {activeRoi.y}) · {activeRoi.width}×{activeRoi.height} px
                    </p>
                    <button
                      type="button"
                      onClick={handleExportRoi}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-teal-900 underline dark:text-teal-300"
                    >
                      <Download className="h-3 w-3" />
                      Export JSON
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {railTab === 'inspector' ? (
              !selectedInstance ? (
                <div className="py-8 text-center text-slate-500 dark:text-slate-400">
                  <Layers className="mx-auto h-4 w-4 text-slate-400" />
                  <p className="mt-2">Click any nucleus contour in the canvas to inspect it.</p>
                </div>
              ) : (
                <dl className="space-y-2.5">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Global ID</dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {selectedInstance.globalInstanceId ?? 'Unassigned'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Local ID</dt>
                    <dd className="font-mono text-slate-800 dark:text-slate-200">
                      {selectedInstance.localInstanceId}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Tiles</dt>
                    <dd className="font-mono text-slate-800 dark:text-slate-200">
                      {selectedInstance.originTileIds.join(', ')}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Centroid</dt>
                    <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                      ({selectedInstance.centroid.x}, {selectedInstance.centroid.y}) px
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Area (raw/ref)</dt>
                    <dd className="font-mono text-slate-800 tabular-nums dark:text-slate-200">
                      {selectedInstance.areaPx} / {selectedInstance.refinedAreaPx ?? '—'} px²
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Match</dt>
                    <dd>
                      <DecisionLabel decision={selectedInstance.matchingStatus} />
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">State</dt>
                    <dd>
                      <ReliabilityLabel state={selectedInstance.reliabilityState} />
                    </dd>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-2.5 font-mono text-[11px] tabular-nums text-slate-600 dark:border-slate-800 dark:text-slate-400">
                    <span>Seg U: {formatNum(selectedInstance.segmentationUncertainty, 2)}</span>
                    <span>Inst U: {formatNum(selectedInstance.instanceUncertainty, 2)}</span>
                    <span>Assoc U: {formatNum(selectedInstance.associationUncertainty, 2)}</span>
                    <span>Bnd U: {formatNum(selectedInstance.boundaryUncertainty, 2)}</span>
                  </div>

                  {/* Interactive Curation & Pathologist Classification */}
                  <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400">
                      <span className="font-medium text-slate-800 dark:text-slate-200">Cell class</span>
                      <select
                        value={selectedInstance.cellClass ?? 'unclassified'}
                        onChange={(e) => handleClassifySelected(e.target.value as NucleusCellClass)}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs capitalize text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        <option value="unclassified">Unclassified</option>
                        <option value="tumor">Tumor</option>
                        <option value="lymphocyte">Lymphocyte</option>
                        <option value="stromal">Stromal</option>
                        <option value="macrophage">Macrophage</option>
                        <option value="necrotic">Necrotic</option>
                      </select>
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={handleSplitSelected}
                        className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        title="Split nucleus along major axis"
                      >
                        <Scissors className="h-3 w-3" />
                        Split
                      </button>
                      <button
                        type="button"
                        onClick={handleMergeNearest}
                        className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        title="Merge with nearest neighbor"
                      >
                        <Merge className="h-3 w-3" />
                        Merge
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteSelected}
                        className="inline-flex items-center justify-center gap-1 rounded border border-red-200 bg-white px-2 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                        title="Delete nucleus"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-2 pt-2">
                    <Button
                      variant="secondary"
                      className="flex-1"
                      onClick={() => setActiveModule('uncertainty')}
                    >
                      Adjudicate
                    </Button>
                    <Button
                      variant="secondary"
                      className="flex-1"
                      onClick={() => setActiveModule('boundaries')}
                    >
                      Boundary
                    </Button>
                  </div>
                </dl>
              )
            ) : null}

            {railTab === 'tiles' ? (
              <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto font-mono text-[11px] tabular-nums dark:divide-slate-800">
                {displayTiles.map((t) => (
                  <button
                    key={t.tileId}
                    type="button"
                    onClick={() =>
                      setFocusTarget({
                        x: t.x + t.width / 2,
                        y: t.y + t.height / 2,
                        zoom: 1.6,
                        nonce: Date.now(),
                      })
                    }
                    className="flex w-full items-center justify-between py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100">{t.tileId}</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      ({t.x}, {t.y}) · {t.width}×{t.height}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {railTab === 'pins' ? (
              <div className="space-y-4">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                      <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                      Bookmarks ({slideBookmarks.length})
                    </span>
                  </div>
                  {slideBookmarks.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Select the Pin tool on the viewer toolbar and click anywhere on the slide.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {slideBookmarks.map((bm, i) => (
                        <div key={bm.id} className="flex items-center justify-between gap-2 py-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setFocusTarget({ x: bm.x, y: bm.y, zoom: 2.2, nonce: Date.now() })
                            }
                            className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-slate-800 hover:text-teal-700 dark:text-slate-200 dark:hover:text-teal-400"
                          >
                            #{i + 1} · ({bm.x}, {bm.y})
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteBookmark(bm.id)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label="Delete pin"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                      <PenTool className="h-3.5 w-3.5 text-pink-600" />
                      Polygons ({slideAnnotations.length})
                    </span>
                    {slideAnnotations.length > 0 ? (
                      <button
                        type="button"
                        onClick={handleExportAnnotationsGeoJson}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
                      >
                        <Download className="h-3 w-3" />
                        GeoJSON
                      </button>
                    ) : null}
                  </div>
                  {slideAnnotations.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Select the Polygon tool, click vertices, then press Enter or double-click.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {slideAnnotations.map((ann) => (
                        <div key={ann.id} className="flex items-center justify-between gap-2 py-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const cx = ann.points.reduce((s, p) => s + p.x, 0) / ann.points.length;
                              const cy = ann.points.reduce((s, p) => s + p.y, 0) / ann.points.length;
                              setFocusTarget({ x: cx, y: cy, zoom: 2.2, nonce: Date.now() });
                            }}
                            className="min-w-0 flex-1 truncate text-left text-[11px] text-slate-800 hover:text-pink-600 dark:text-slate-200 dark:hover:text-pink-400"
                          >
                            {ann.label} · {ann.points.length} pts
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteAnnotation(ann.id)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label="Delete polygon annotation"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </Surface>
      </div>
    </div>
  );
}
