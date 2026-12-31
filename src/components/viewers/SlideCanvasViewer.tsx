import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BoxSelect,
  Camera,
  Hand,
  MapPin,
  Maximize2,
  Minimize2,
  PenTool,
  PlusCircle,
  RotateCcw,
  Ruler,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ImageFilters,
  ManualAnnotation,
  NucleusInstance,
  Point2D,
  RoiSelection,
  Slide,
  SlideBookmark,
  StainChannel,
  Tile,
  ViewerViewport,
} from '../../types/research';
import { buildBlendedStainCanvas, buildStainChannelCanvas } from '../../services/histoEngine';
import { cn } from '../common/UI';

export interface ViewerLayers {
  original: boolean;
  tissueMask: boolean;
  tileGrid: boolean;
  rawPredictions: boolean;
  reconciledMasks: boolean;
  boundaryRefinement: boolean;
  uncertaintyMap: boolean;
}

export interface SlideCanvasViewerProps {
  slide: Slide;
  tiles: Tile[];
  instances: NucleusInstance[];
  layers: ViewerLayers;
  overlayOpacity: number;
  selectedInstanceId: string | null;
  onSelectInstance?: (instance: NucleusInstance | null) => void;
  splitMode?: boolean;
  heightClass?: string;
  showMinimap?: boolean;
  roi?: RoiSelection | null;
  onRoiChange?: (roi: RoiSelection | null) => void;
  focusTarget?: { x: number; y: number; zoom?: number; nonce: number } | null;
  viewport?: ViewerViewport | null;
  onViewportChange?: (vp: ViewerViewport) => void;
  imageFilters?: ImageFilters;
  annotations?: ManualAnnotation[];
  onAddAnnotation?: (points: Point2D[]) => void;
  bookmarks?: SlideBookmark[];
  onAddBookmark?: (x: number, y: number) => void;
  onSelectBookmark?: (bookmark: SlideBookmark) => void;
  enableMicroscopeTools?: boolean;
  stainChannel?: StainChannel;
  stainBlend?: number;
  onAddNucleus?: (x: number, y: number) => void;
}

type ToolMode = 'pan' | 'roi' | 'ruler' | 'annotate' | 'pin' | 'add_nucleus';

export function SlideCanvasViewer({
  slide,
  tiles,
  instances,
  layers,
  overlayOpacity,
  selectedInstanceId,
  onSelectInstance,
  splitMode = false,
  heightClass = 'h-[560px]',
  showMinimap = false,
  roi = null,
  onRoiChange,
  focusTarget = null,
  viewport = null,
  onViewportChange,
  imageFilters = { brightness: 100, contrast: 100, saturation: 100 },
  annotations = [],
  onAddAnnotation,
  bookmarks = [],
  onAddBookmark,
  enableMicroscopeTools = false,
  stainChannel = 'he',
  stainBlend = 50,
  onAddNucleus,
}: SlideCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const stainCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);

  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [internalZoom, setInternalZoom] = useState(1);
  const [internalPan, setInternalPan] = useState({ x: 0, y: 0 });

  const zoom = viewport ? viewport.zoom : internalZoom;
  const pan = viewport ? { x: viewport.panX, y: viewport.panY } : internalPan;

  const updateViewport = useCallback(
    (nextZoom: number, nextPan: { x: number; y: number }) => {
      if (onViewportChange) {
        onViewportChange({ zoom: nextZoom, panX: nextPan.x, panY: nextPan.y });
      } else {
        setInternalZoom(nextZoom);
        setInternalPan(nextPan);
      }
    },
    [onViewportChange]
  );

  const [toolMode, setToolMode] = useState<ToolMode>('pan');
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0, slideX: 0, slideY: 0 });
  const [draftRoi, setDraftRoi] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [rulerStart, setRulerStart] = useState<Point2D | null>(null);
  const [rulerEnd, setRulerEnd] = useState<Point2D | null>(null);
  const [draftPolygon, setDraftPolygon] = useState<Point2D[]>([]);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const slideW = slide.metadata.widthPx ?? imageRef.current?.naturalWidth ?? 1200;
  const slideH = slide.metadata.heightPx ?? imageRef.current?.naturalHeight ?? 900;
  const baseMag = slide.metadata.magnification ?? 20;
  const mpp = slide.metadata.micronsPerPixelX;

  useEffect(() => {
    setImgLoaded(false);
    setImgError(false);
    if (!slide.imageUrl) {
      imageRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      imageRef.current = img;
      setImgLoaded(true);
    };
    img.onerror = () => {
      imageRef.current = null;
      setImgError(true);
    };
    img.src = slide.imageUrl;
  }, [slide.imageUrl]);

  const fitToScreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const scaleX = (rect.width - 32) / slideW;
    const scaleY = (rect.height - 32) / slideH;
    const nextZoom = Math.max(0.15, Math.min(scaleX, scaleY));
    updateViewport(nextZoom, {
      x: (rect.width - slideW * nextZoom) / 2,
      y: (rect.height - slideH * nextZoom) / 2,
    });
  }, [slideW, slideH, updateViewport]);

  const applyMagnification = useCallback(
    (targetMag: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const nextZoom = Math.max(0.15, Math.min(8, targetMag / baseMag));
      const cx = (rect.width / 2 - pan.x) / zoom;
      const cy = (rect.height / 2 - pan.y) / zoom;
      updateViewport(nextZoom, {
        x: rect.width / 2 - cx * nextZoom,
        y: rect.height / 2 - cy * nextZoom,
      });
    },
    [baseMag, pan.x, pan.y, zoom, updateViewport]
  );

  useEffect(() => {
    if (!viewport) {
      fitToScreen();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slide.id, imgLoaded]);

  useEffect(() => {
    if (!focusTarget || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const targetZoom = Math.max(0.5, Math.min(5, focusTarget.zoom ?? 2.0));
    updateViewport(targetZoom, {
      x: rect.width / 2 - focusTarget.x * targetZoom,
      y: rect.height / 2 - focusTarget.y * targetZoom,
    });
  }, [focusTarget, updateViewport]);

  const finishPolygon = useCallback(() => {
    if (draftPolygon.length >= 3 && onAddAnnotation) {
      onAddAnnotation(draftPolygon);
    }
    setDraftPolygon([]);
  }, [draftPolygon, onAddAnnotation]);

  useEffect(() => {
    if (toolMode !== 'annotate') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finishPolygon();
      } else if (e.key === 'Escape') {
        setDraftPolygon([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toolMode, finishPolygon]);

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0D1524';
    ctx.fillRect(0, 0, width, height);

    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, slideW, slideH);

    if (layers.original && imageRef.current && imgLoaded) {
      let source: CanvasImageSource = imageRef.current;
      if (stainChannel !== 'he') {
        const cacheKey = `${slide.id}:${stainChannel}`;
        if (stainCacheRef.current?.key === cacheKey) {
          source = stainCacheRef.current.canvas;
        } else {
          const built = buildStainChannelCanvas(imageRef.current, stainChannel, 960);
          if (built) {
            stainCacheRef.current = { key: cacheKey, canvas: built };
            source = built;
          }
        }
      } else if (Math.abs(stainBlend - 50) >= 3) {
        const roundedBlend = Math.round(stainBlend / 5) * 5;
        const cacheKey = `${slide.id}:blend:${roundedBlend}`;
        if (stainCacheRef.current?.key === cacheKey) {
          source = stainCacheRef.current.canvas;
        } else {
          const built = buildBlendedStainCanvas(imageRef.current, roundedBlend, 880);
          if (built) {
            stainCacheRef.current = { key: cacheKey, canvas: built };
            source = built;
          }
        }
      }
      ctx.save();
      ctx.filter = `brightness(${imageFilters.brightness}%) contrast(${imageFilters.contrast}%) saturate(${imageFilters.saturation}%)`;
      ctx.drawImage(source, 0, 0, slideW, slideH);
      ctx.restore();
    } else if (layers.original && !slide.imageUrl) {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(0, 0, slideW, slideH);
      ctx.fillStyle = '#334155';
      ctx.font = `${Math.max(14, 14 / zoom)}px "IBM Plex Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(
        'WSI Pyramid preview requires an optional external OpenSlide tile server',
        slideW / 2,
        slideH / 2
      );
      ctx.textAlign = 'left';
    }

    if (layers.tissueMask && tiles.length > 0) {
      ctx.save();
      ctx.globalAlpha = overlayOpacity * 0.35;
      tiles.forEach((tile) => {
        if ((tile.tissueRatio ?? 0) > 0.35) {
          ctx.fillStyle = '#0D9488';
          ctx.fillRect(tile.x, tile.y, tile.width, tile.height);
        }
      });
      ctx.restore();
    }

    const drawPolygon = (pts: Point2D[]) => {
      if (pts.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
    };

    const drawOverlayStack = (allowReconciled: boolean, allowRaw: boolean) => {
      if (layers.tileGrid && tiles.length > 0) {
        ctx.save();
        const lw = 1 / zoom;
        tiles.forEach((tile) => {
          ctx.strokeStyle = 'rgba(20, 184, 166, 0.72)';
          ctx.lineWidth = lw;
          ctx.setLineDash([5 / zoom, 4 / zoom]);
          ctx.strokeRect(tile.x, tile.y, tile.width, tile.height);

          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(11, 18, 32, 0.72)';
          const fontSize = Math.max(9, Math.min(13, 11 / zoom));
          ctx.fillRect(tile.x + 2 / zoom, tile.y + 2 / zoom, 46 / zoom, fontSize + 5 / zoom);
          ctx.fillStyle = '#E2E8F0';
          ctx.font = `${fontSize}px "IBM Plex Mono", monospace`;
          ctx.fillText(tile.tileId, tile.x + 5 / zoom, tile.y + fontSize + 2 / zoom);
        });
        ctx.restore();
      }

      if (layers.uncertaintyMap && instances.length > 0) {
        ctx.save();
        instances.forEach((inst) => {
          const u = Math.max(
            inst.segmentationUncertainty ?? 0,
            inst.associationUncertainty ?? 0,
            inst.boundaryUncertainty ?? 0
          );
          const radius = Math.sqrt(inst.areaPx / Math.PI) * 2.1;
          const grad = ctx.createRadialGradient(
            inst.centroid.x,
            inst.centroid.y,
            2,
            inst.centroid.x,
            inst.centroid.y,
            radius
          );
          if (u >= 0.45) {
            grad.addColorStop(0, `rgba(220, 38, 38, ${overlayOpacity * 0.72})`);
            grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
          } else if (u >= 0.25) {
            grad.addColorStop(0, `rgba(217, 119, 6, ${overlayOpacity * 0.65})`);
            grad.addColorStop(1, 'rgba(217, 119, 6, 0)');
          } else {
            grad.addColorStop(0, `rgba(15, 118, 110, ${overlayOpacity * 0.35})`);
            grad.addColorStop(1, 'rgba(15, 118, 110, 0)');
          }
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(inst.centroid.x, inst.centroid.y, radius, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      }

      if (allowRaw && layers.rawPredictions && instances.length > 0) {
        ctx.save();
        instances.forEach((inst) => {
          drawPolygon(inst.rawContour);
          ctx.fillStyle = `rgba(99, 102, 241, ${overlayOpacity * 0.22})`;
          ctx.fill();
          ctx.strokeStyle = 'rgba(79, 70, 229, 0.9)';
          ctx.lineWidth = 1.5 / zoom;
          ctx.setLineDash([4 / zoom, 3 / zoom]);
          ctx.stroke();
        });
        ctx.restore();
      }

      if (allowReconciled && layers.reconciledMasks && instances.length > 0) {
        ctx.save();
        instances.forEach((inst) => {
          const isSelected =
            selectedInstanceId === inst.globalInstanceId ||
            selectedInstanceId === inst.localInstanceId;
          const pts = inst.refinedContour ?? inst.rawContour;
          drawPolygon(pts);

          let stroke = '#059669';
          let fill = `rgba(5, 150, 105, ${overlayOpacity * 0.28})`;
          if (inst.reliabilityState === 'uncertain') {
            stroke = '#D97706';
            fill = `rgba(217, 119, 6, ${overlayOpacity * 0.32})`;
          } else if (inst.reliabilityState === 'rejected') {
            stroke = '#DC2626';
            fill = `rgba(220, 38, 38, ${overlayOpacity * 0.32})`;
          }

          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = isSelected ? '#FFFFFF' : stroke;
          ctx.lineWidth = (isSelected ? 3 : 1.75) / zoom;
          ctx.stroke();

          if (isSelected) {
            ctx.strokeStyle = '#0F766E';
            ctx.lineWidth = 1.5 / zoom;
            ctx.stroke();
          } else if (inst.cellClass && inst.cellClass !== 'unclassified') {
            const classColors: Record<string, string> = {
              tumor: '#E11D48',
              lymphocyte: '#0284C7',
              stromal: '#0D9488',
              macrophage: '#D97706',
              necrotic: '#64748B',
            };
            const ringColor = classColors[inst.cellClass];
            if (ringColor) {
              ctx.save();
              ctx.strokeStyle = ringColor;
              ctx.lineWidth = 2.1 / zoom;
              ctx.setLineDash([3 / zoom, 2 / zoom]);
              ctx.stroke();
              ctx.restore();
            }
          }
        });
        ctx.restore();
      }

      if (allowReconciled && layers.boundaryRefinement && instances.length > 0) {
        ctx.save();
        instances.forEach((inst) => {
          if (!inst.refinedContour) return;
          drawPolygon(inst.refinedContour);
          ctx.strokeStyle = `rgba(45, 212, 191, ${Math.min(1, overlayOpacity + 0.15)})`;
          ctx.lineWidth = 2.1 / zoom;
          ctx.stroke();
        });
        ctx.restore();
      }
    };

    if (splitMode) {
      const splitSlideX = slideW * splitRatio;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitSlideX, slideH);
      ctx.clip();
      drawOverlayStack(false, true);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(splitSlideX, 0, slideW - splitSlideX, slideH);
      ctx.clip();
      drawOverlayStack(true, false);
      ctx.restore();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2 / zoom;
      ctx.beginPath();
      ctx.moveTo(splitSlideX, 0);
      ctx.lineTo(splitSlideX, slideH);
      ctx.stroke();
    } else {
      drawOverlayStack(true, true);
    }

    // Persisted manual ground-truth polygon annotations
    if (annotations.length > 0) {
      ctx.save();
      annotations.forEach((ann) => {
        if (ann.points.length < 3) return;
        drawPolygon(ann.points);
        ctx.fillStyle = 'rgba(236, 72, 153, 0.18)';
        ctx.fill();
        ctx.strokeStyle = '#EC4899';
        ctx.lineWidth = 2 / zoom;
        ctx.stroke();
      });
      ctx.restore();
    }

    // Active draft polygon
    if (draftPolygon.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(draftPolygon[0].x, draftPolygon[0].y);
      for (let i = 1; i < draftPolygon.length; i++) {
        ctx.lineTo(draftPolygon[i].x, draftPolygon[i].y);
      }
      if (cursorCoords) {
        ctx.lineTo(cursorCoords.x, cursorCoords.y);
      }
      ctx.strokeStyle = '#F472B6';
      ctx.lineWidth = 2 / zoom;
      ctx.setLineDash([4 / zoom, 3 / zoom]);
      ctx.stroke();
      ctx.setLineDash([]);
      draftPolygon.forEach((pt) => {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#EC4899';
        ctx.lineWidth = 1.5 / zoom;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }

    // Ruler measurement line
    if (rulerStart && rulerEnd) {
      ctx.save();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2 / zoom;
      ctx.beginPath();
      ctx.moveTo(rulerStart.x, rulerStart.y);
      ctx.lineTo(rulerEnd.x, rulerEnd.y);
      ctx.stroke();

      [rulerStart, rulerEnd].forEach((pt) => {
        ctx.fillStyle = '#0B1220';
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.8 / zoom;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      const distPx = Math.hypot(rulerEnd.x - rulerStart.x, rulerEnd.y - rulerStart.y);
      const label = mpp ? `${(distPx * mpp).toFixed(1)} µm (${Math.round(distPx)} px)` : `${Math.round(distPx)} px`;
      const mx = (rulerStart.x + rulerEnd.x) / 2;
      const my = (rulerStart.y + rulerEnd.y) / 2 - 10 / zoom;
      const fontSize = 11 / zoom;
      ctx.font = `600 ${fontSize}px "IBM Plex Mono", monospace`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(11, 18, 32, 0.88)';
      ctx.fillRect(mx - tw / 2 - 5 / zoom, my - fontSize, tw + 10 / zoom, fontSize + 6 / zoom);
      ctx.fillStyle = '#E0F2FE';
      ctx.fillText(label, mx - tw / 2, my + 2 / zoom);
      ctx.restore();
    }

    // Persisted numbered bookmark pins
    if (bookmarks.length > 0) {
      ctx.save();
      bookmarks.forEach((bm, idx) => {
        const r = 10 / zoom;
        ctx.fillStyle = '#0F766E';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.8 / zoom;
        ctx.beginPath();
        ctx.arc(bm.x, bm.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 ${10 / zoom}px "IBM Plex Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), bm.x, bm.y);
      });
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.restore();
    }

    // Active or draft ROI selection box
    const box = draftRoi ?? (roi && roi.slideId === slide.id ? roi : null);
    if (box && box.width > 2 && box.height > 2) {
      ctx.save();
      ctx.fillStyle = 'rgba(20, 184, 166, 0.12)';
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.strokeStyle = '#14B8A6';
      ctx.lineWidth = 2 / zoom;
      ctx.setLineDash([6 / zoom, 3 / zoom]);
      ctx.strokeRect(box.x, box.y, box.width, box.height);
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 1 / zoom;
    ctx.strokeRect(0, 0, slideW, slideH);

    ctx.restore();

    // Minimap overview render
    if (showMinimap && minimapRef.current) {
      const mm = minimapRef.current;
      const mmCtx = mm.getContext('2d');
      if (mmCtx) {
        const mw = mm.width;
        const mh = mm.height;
        mmCtx.clearRect(0, 0, mw, mh);
        mmCtx.fillStyle = '#0B1220';
        mmCtx.fillRect(0, 0, mw, mh);

        const s = Math.min(mw / slideW, mh / slideH);
        const ox = (mw - slideW * s) / 2;
        const oy = (mh - slideH * s) / 2;

        if (imageRef.current && imgLoaded) {
          mmCtx.drawImage(imageRef.current, ox, oy, slideW * s, slideH * s);
        } else {
          mmCtx.fillStyle = '#334155';
          mmCtx.fillRect(ox, oy, slideW * s, slideH * s);
        }

        instances.forEach((inst) => {
          if (inst.reliabilityState === 'uncertain' || inst.reliabilityState === 'rejected') {
            mmCtx.fillStyle = inst.reliabilityState === 'rejected' ? '#EF4444' : '#F59E0B';
            mmCtx.beginPath();
            mmCtx.arc(ox + inst.centroid.x * s, oy + inst.centroid.y * s, 2.6, 0, Math.PI * 2);
            mmCtx.fill();
          }
        });

        bookmarks.forEach((bm) => {
          mmCtx.fillStyle = '#14B8A6';
          mmCtx.beginPath();
          mmCtx.arc(ox + bm.x * s, oy + bm.y * s, 2.4, 0, Math.PI * 2);
          mmCtx.fill();
        });

        const vx = ox + (-pan.x / zoom) * s;
        const vy = oy + (-pan.y / zoom) * s;
        const vw = (width / zoom) * s;
        const vh = (height / zoom) * s;
        mmCtx.strokeStyle = '#14B8A6';
        mmCtx.lineWidth = 1.5;
        mmCtx.strokeRect(vx, vy, vw, vh);
      }
    }
  }, [
    pan,
    zoom,
    slideW,
    slideH,
    layers,
    tiles,
    instances,
    overlayOpacity,
    selectedInstanceId,
    imgLoaded,
    splitMode,
    splitRatio,
    slide.imageUrl,
    slide.id,
    draftRoi,
    roi,
    showMinimap,
    imageFilters,
    annotations,
    draftPolygon,
    cursorCoords,
    rulerStart,
    rulerEnd,
    bookmarks,
    mpp,
    stainChannel,
    stainBlend,
  ]);

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  useEffect(() => {
    const observer = new ResizeObserver(() => renderCanvas());
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [renderCanvas]);

  const clientToSlide = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    const nextZoom = Math.max(0.15, Math.min(8, zoom * factor));
    updateViewport(nextZoom, {
      x: mx - (mx - pan.x) * (nextZoom / zoom),
      y: my - (my - pan.y) * (nextZoom / zoom),
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToSlide(e.clientX, e.clientY);
    const sx = Math.max(0, Math.min(slideW, pt.x));
    const sy = Math.max(0, Math.min(slideH, pt.y));

    if (toolMode === 'ruler') {
      if (!rulerStart || rulerEnd) {
        setRulerStart({ x: sx, y: sy });
        setRulerEnd(null);
      } else {
        setRulerEnd({ x: sx, y: sy });
      }
      return;
    }

    if (toolMode === 'annotate') {
      setDraftPolygon((prev) => [...prev, { x: Math.round(sx), y: Math.round(sy) }]);
      return;
    }

    if (toolMode === 'pin' && onAddBookmark) {
      onAddBookmark(Math.round(sx), Math.round(sy));
      return;
    }

    if (toolMode === 'add_nucleus' && onAddNucleus) {
      onAddNucleus(Math.round(sx), Math.round(sy));
      return;
    }

    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
      slideX: sx,
      slideY: sy,
    };
    if (toolMode === 'roi') {
      setDraftRoi({ x: sx, y: sy, width: 0, height: 0 });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToSlide(e.clientX, e.clientY);
    if (pt.x >= 0 && pt.x <= slideW && pt.y >= 0 && pt.y <= slideH) {
      setCursorCoords({ x: Math.round(pt.x), y: Math.round(pt.y) });
    } else {
      setCursorCoords(null);
    }

    if (toolMode === 'ruler' && rulerStart && !rulerEnd) {
      setRulerEnd({
        x: Math.max(0, Math.min(slideW, pt.x)),
        y: Math.max(0, Math.min(slideH, pt.y)),
      });
      return;
    }

    if (!isDragging) return;

    if (toolMode === 'roi') {
      const cx = Math.max(0, Math.min(slideW, pt.x));
      const cy = Math.max(0, Math.min(slideH, pt.y));
      setDraftRoi({
        x: Math.min(dragStartRef.current.slideX, cx),
        y: Math.min(dragStartRef.current.slideY, cy),
        width: Math.abs(cx - dragStartRef.current.slideX),
        height: Math.abs(cy - dragStartRef.current.slideY),
      });
      return;
    }

    updateViewport(zoom, {
      x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (toolMode === 'ruler' || toolMode === 'annotate' || toolMode === 'pin') return;

    const moved =
      Math.hypot(e.clientX - dragStartRef.current.x, e.clientY - dragStartRef.current.y) > 5;
    setIsDragging(false);

    if (toolMode === 'roi') {
      if (draftRoi && draftRoi.width > 12 && draftRoi.height > 12 && onRoiChange) {
        onRoiChange({
          slideId: slide.id,
          x: Math.round(draftRoi.x),
          y: Math.round(draftRoi.y),
          width: Math.round(draftRoi.width),
          height: Math.round(draftRoi.height),
          createdAt: new Date().toISOString(),
        });
      }
      setDraftRoi(null);
      return;
    }

    if (!moved && onSelectInstance && instances.length > 0) {
      const pt = clientToSlide(e.clientX, e.clientY);
      let closest: NucleusInstance | null = null;
      let minDist = 28 / Math.min(1, zoom);
      for (const inst of instances) {
        const d = Math.hypot(inst.centroid.x - pt.x, inst.centroid.y - pt.y);
        if (d < minDist) {
          minDist = d;
          closest = inst;
        }
      }
      onSelectInstance(closest);
    }
  };

  const handleMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const mm = minimapRef.current;
    const container = containerRef.current;
    if (!mm || !container) return;
    const rect = mm.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * mm.width;
    const my = ((e.clientY - rect.top) / rect.height) * mm.height;
    const s = Math.min(mm.width / slideW, mm.height / slideH);
    const ox = (mm.width - slideW * s) / 2;
    const oy = (mm.height - slideH * s) / 2;
    const slideX = (mx - ox) / s;
    const slideY = (my - oy) / s;

    const cRect = container.getBoundingClientRect();
    updateViewport(zoom, {
      x: cRect.width / 2 - slideX * zoom,
      y: cRect.height / 2 - slideY * zoom,
    });
  };

  const handleExportSnapshot = () => {
    const src = canvasRef.current;
    if (!src) return;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(src, 0, 0);

    // Stamp crisp scale bar & slide caption into PNG snapshot
    const dpr = window.devicePixelRatio || 1;
    const barLabel = mpp ? `${Math.round((80 / zoom) * mpp)} µm` : `${Math.round(80 / zoom)} px`;
    ctx.scale(dpr, dpr);
    const w = out.width / dpr;
    const h = out.height / dpr;
    ctx.fillStyle = 'rgba(11, 18, 32, 0.85)';
    ctx.fillRect(14, h - 38, 280, 26);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(
      `${slide.id} · ${Math.round(zoom * baseMag)}x · Scale: ${barLabel}`,
      22,
      h - 21
    );
    ctx.fillRect(w - 110, h - 22, 84, 3);

    try {
      const url = out.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slide.id}-snapshot.png`;
      a.click();
    } catch {
      // ignore tainted canvas errors on remote images
    }
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  const scaleBarUm = mpp ? Math.round((80 / zoom) * mpp) : null;
  const cursorClass =
    toolMode === 'pan' ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative w-full overflow-hidden rounded-md border border-slate-300 bg-[#0D1524] select-none dark:border-slate-700',
        isFullscreen ? 'h-screen' : heightClass
      )}
    >
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => {
          if (toolMode === 'annotate') finishPolygon();
        }}
        onPointerLeave={() => {
          setIsDragging(false);
          setDraftRoi(null);
          setCursorCoords(null);
        }}
        className={cn('h-full w-full', cursorClass)}
        aria-label={`Interactive histopathology slide canvas for ${slide.displayName}`}
      />

      {imgError ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0D1524]/90 p-6 text-center">
          <p className="text-xs text-slate-300">
            Image preview could not be decoded in browser. For SVS/NDPI/BigTIFF whole slides, attach
            an optional external OpenSlide GPU server.
          </p>
        </div>
      ) : null}

      {/* Top-left microscope toolbar */}
      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-0.5 rounded-md border border-white/15 bg-[#0B1220]/90 p-1 text-white backdrop-blur-sm">
        <button
          type="button"
          onClick={() => setToolMode('pan')}
          className={cn('rounded p-1.5', toolMode === 'pan' ? 'bg-teal-600' : 'hover:bg-white/10')}
          title="Pan & inspect nuclei"
          aria-label="Pan and inspect tool"
        >
          <Hand className="h-3.5 w-3.5" />
        </button>

        {onRoiChange ? (
          <button
            type="button"
            onClick={() => setToolMode('roi')}
            className={cn('rounded p-1.5', toolMode === 'roi' ? 'bg-teal-600' : 'hover:bg-white/10')}
            title="Draw ROI bounding box"
            aria-label="ROI box selection tool"
          >
            <BoxSelect className="h-3.5 w-3.5" />
          </button>
        ) : null}

        {enableMicroscopeTools ? (
          <>
            <button
              type="button"
              onClick={() => {
                setToolMode('ruler');
                setRulerStart(null);
                setRulerEnd(null);
              }}
              className={cn(
                'rounded p-1.5',
                toolMode === 'ruler' ? 'bg-sky-600' : 'hover:bg-white/10'
              )}
              title="Micron ruler (click two points)"
              aria-label="Ruler measurement tool"
            >
              <Ruler className="h-3.5 w-3.5" />
            </button>
            {onAddAnnotation ? (
              <button
                type="button"
                onClick={() => {
                  setToolMode('annotate');
                  setDraftPolygon([]);
                }}
                className={cn(
                  'rounded p-1.5',
                  toolMode === 'annotate' ? 'bg-pink-600' : 'hover:bg-white/10'
                )}
                title="Draw polygon annotation (Enter or dbl-click to close)"
                aria-label="Manual polygon annotation tool"
              >
                <PenTool className="h-3.5 w-3.5" />
              </button>
            ) : null}
            {onAddBookmark ? (
              <button
                type="button"
                onClick={() => setToolMode('pin')}
                className={cn(
                  'rounded p-1.5',
                  toolMode === 'pin' ? 'bg-emerald-600' : 'hover:bg-white/10'
                )}
                title="Drop bookmark pin"
                aria-label="Bookmark pin tool"
              >
                <MapPin className="h-3.5 w-3.5" />
              </button>
            ) : null}
            {onAddNucleus ? (
              <button
                type="button"
                onClick={() => setToolMode('add_nucleus')}
                className={cn(
                  'rounded p-1.5',
                  toolMode === 'add_nucleus' ? 'bg-violet-600' : 'hover:bg-white/10'
                )}
                title="Add nucleus manually (click slide)"
                aria-label="Add nucleus tool"
              >
                <PlusCircle className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </>
        ) : null}

        <span className="mx-0.5 h-4 w-px bg-white/15" />

        <button
          type="button"
          onClick={() => updateViewport(Math.min(8, zoom * 1.25), pan)}
          className="rounded p-1.5 hover:bg-white/10"
          title="Zoom in"
          aria-label="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => updateViewport(Math.max(0.15, zoom * 0.8), pan)}
          className="rounded p-1.5 hover:bg-white/10"
          title="Zoom out"
          aria-label="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={fitToScreen}
          className="rounded p-1.5 hover:bg-white/10"
          title="Fit slide to view"
          aria-label="Fit slide to view"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        {enableMicroscopeTools ? (
          <>
            <span className="mx-0.5 hidden h-4 w-px bg-white/15 sm:inline-block" />
            <div className="hidden items-center gap-0.5 sm:flex">
              {([10, 20, 40] as const).map((mag) => (
                <button
                  key={mag}
                  type="button"
                  onClick={() => applyMagnification(mag)}
                  className="rounded px-1.5 py-1 font-mono text-[10px] text-slate-200 hover:bg-white/10"
                  title={`Jump to ${mag}x objective`}
                >
                  {mag}x
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportSnapshot}
              className="rounded p-1.5 hover:bg-white/10"
              title="Export annotated PNG snapshot"
              aria-label="Export annotated PNG snapshot"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>
          </>
        ) : null}

        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          className="rounded p-1.5 hover:bg-white/10"
          title="Toggle fullscreen"
          aria-label="Toggle fullscreen"
        >
          {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
        </button>
        <span className="border-l border-white/15 px-2 font-mono text-[11px] text-slate-200 tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
      </div>

      {/* Active tool hint */}
      {toolMode === 'annotate' && draftPolygon.length > 0 ? (
        <div className="absolute top-14 left-3 flex items-center gap-2 rounded border border-pink-400/50 bg-[#0B1220]/90 px-2.5 py-1 text-[11px] text-pink-200">
          <span>{draftPolygon.length} pts · Enter or dbl-click to save</span>
          <button
            type="button"
            onClick={finishPolygon}
            className="rounded bg-pink-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-pink-500"
          >
            Save
          </button>
        </div>
      ) : null}

      {/* Split comparison curtain slider */}
      {splitMode ? (
        <div className="absolute top-3 right-3 flex items-center gap-2 rounded-md border border-white/15 bg-[#0B1220]/90 px-3 py-1.5 text-[11px] text-slate-200 backdrop-blur-sm">
          <span>Raw</span>
          <input
            type="range"
            min={0.1}
            max={0.9}
            step={0.01}
            value={splitRatio}
            onChange={(e) => setSplitRatio(Number(e.target.value))}
            aria-label="Split comparison position"
            className="w-24"
          />
          <span>Reconciled</span>
        </div>
      ) : null}

      {/* Minimap overview navigator */}
      {showMinimap ? (
        <div className="absolute right-3 bottom-12 overflow-hidden rounded border border-white/25 bg-[#0B1220]/90 p-1 shadow-sm">
          <canvas
            ref={minimapRef}
            width={156}
            height={100}
            onClick={handleMinimapClick}
            className="block h-[84px] w-[132px] cursor-pointer"
            title="Click minimap to jump viewport"
            aria-label="Slide overview minimap"
          />
          <p className="mt-0.5 text-center font-mono text-[9px] text-slate-400">
            Overview · click to jump
          </p>
        </div>
      ) : null}

      {/* Bottom coordinate & dynamic scale bar */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap items-end justify-between gap-2">
        <div className="flex items-center gap-3 rounded-md border border-white/15 bg-[#0B1220]/90 px-2.5 py-1 font-mono text-[11px] text-slate-200 tabular-nums backdrop-blur-sm">
          <span>
            {cursorCoords
              ? `x: ${cursorCoords.x} px  y: ${cursorCoords.y} px`
              : `${slideW} × ${slideH} px`}
          </span>
          {cursorCoords && mpp ? (
            <span className="text-slate-400">
              ({(cursorCoords.x * mpp).toFixed(1)}, {(cursorCoords.y * mpp).toFixed(1)} µm)
            </span>
          ) : null}
        </div>

        <div className="flex flex-col items-end gap-0.5 rounded-md border border-white/15 bg-[#0B1220]/90 px-2.5 py-1 font-mono text-[10px] text-slate-200 tabular-nums backdrop-blur-sm">
          <span>{scaleBarUm !== null ? `${scaleBarUm} µm` : `${Math.round(80 / zoom)} px`}</span>
          <div className="h-0.5 w-20 bg-white" />
        </div>
      </div>
    </div>
  );
}
