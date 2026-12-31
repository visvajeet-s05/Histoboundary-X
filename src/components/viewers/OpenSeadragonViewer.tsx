import React, { useEffect, useRef, useState } from 'react';
import OpenSeadragon from 'openseadragon';
import { Layers, Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { getApiBaseUrl } from '../../services/apiClient';
import type { Slide } from '../../types/research';

export interface OpenSeadragonViewerProps {
  slide: Slide;
  heightClass?: string;
}

/**
 * True pyramidal DeepZoom (DZI) viewer powered by OpenSeadragon.
 * Streams multi-GB SVS / TIFF / DICOM pyramids from FastAPI `/api/slides/{id}/tile-source`
 * (powered by OpenSlide / wsidicom / Pillow fallback), or falls back to direct image mode
 * for local PNG/JPEG microscopy slides.
 */
export function OpenSeadragonViewer({
  slide,
  heightClass = 'h-[560px]',
}: OpenSeadragonViewerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<OpenSeadragon.Viewer | null>(null);
  const [zoomReadout, setZoomReadout] = useState(1);
  const [engineLabel, setEngineLabel] = useState('initializing');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    let cancelled = false;

    const init = async () => {
      setError(null);
      if (viewerRef.current) {
        viewerRef.current.destroy();
        viewerRef.current = null;
      }

      const apiBase = getApiBaseUrl().replace(/\/+$/, '');
      let tileSource: OpenSeadragon.Options['tileSources'] = undefined;
      let engine = 'direct-image';

      // Prefer backend OpenSlide/wsidicom DZI pyramid descriptor when available
      if (apiBase || slide.imageUrl?.includes('/tile-source')) {
        try {
          const url = `${apiBase}/api/slides/${encodeURIComponent(slide.id)}/tile-source`;
          const resp = await fetch(url);
          if (resp.ok) {
            const desc = (await resp.json()) as {
              engine?: string;
              Image: {
                xmlns: string;
                Url: string;
                Format: string;
                Overlap: string;
                TileSize: string;
                Size: { Width: string; Height: string };
              };
            };
            engine = desc.engine ? `DZI · ${desc.engine}` : 'DZI pyramid';
            tileSource = {
              Image: {
                ...desc.Image,
                Url: desc.Image.Url.startsWith('http') ? desc.Image.Url : `${apiBase}${desc.Image.Url}`,
              },
            } as unknown as OpenSeadragon.Options['tileSources'];
          }
        } catch {
          // Fall back to direct image URL below
        }
      }

      if (!tileSource && slide.imageUrl && !slide.imageUrl.includes('/tile-source')) {
        tileSource = {
          type: 'image',
          url: slide.imageUrl,
        };
        engine = 'image-pyramid (client)';
      }

      if (cancelled) return;
      if (!tileSource) {
        setEngineLabel('unavailable');
        setError('Connect a Python FastAPI server with OpenSlide/wsidicom to stream this WSI pyramid.');
        return;
      }

      setEngineLabel(engine);

      const viewer = OpenSeadragon({
        element: el,
        tileSources: tileSource,
        showNavigationControl: false,
        showNavigator: true,
        navigatorPosition: 'BOTTOM_RIGHT',
        navigatorSizeRatio: 0.16,
        animationTime: 0.25,
        blendTime: 0.1,
        maxZoomPixelRatio: 8,
        minZoomLevel: 0.4,
        visibilityRatio: 0.6,
        constrainDuringPan: false,
        gestureSettingsMouse: {
          clickToZoom: false,
          dblClickToZoom: true,
          scrollToZoom: true,
        },
        crossOriginPolicy: 'Anonymous',
      });

      viewer.addHandler('zoom', (ev) => {
        if (typeof ev.zoom === 'number') setZoomReadout(Number(ev.zoom.toFixed(2)));
      });
      viewer.addHandler('open-failed', () => {
        setError('OpenSeadragon could not open the tile source for this slide.');
      });

      viewerRef.current = viewer;
    };

    void init();

    return () => {
      cancelled = true;
      if (viewerRef.current) {
        viewerRef.current.destroy();
        viewerRef.current = null;
      }
    };
  }, [slide.id, slide.imageUrl]);

  return (
    <div className={`relative w-full overflow-hidden rounded-md border border-slate-300 bg-[#0B1220] dark:border-slate-700 ${heightClass}`}>
      <div ref={hostRef} className="h-full w-full" />

      {/* Top instrument badge */}
      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded bg-slate-950/85 px-2.5 py-1 font-mono text-[10px] text-slate-200 backdrop-blur-xs">
        <Layers className="h-3 w-3 text-teal-400" />
        <span>OpenSeadragon</span>
        <span className="text-slate-500">·</span>
        <span className="text-teal-300">{engineLabel}</span>
        <span className="text-slate-500">·</span>
        <span className="tabular-nums">{zoomReadout}×</span>
      </div>

      {/* Compact controls */}
      <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded bg-slate-950/85 p-1 backdrop-blur-xs">
        <button
          type="button"
          onClick={() => viewerRef.current?.viewport.zoomBy(1.4)}
          className="rounded p-1.5 text-slate-200 hover:bg-white/10"
          aria-label="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => viewerRef.current?.viewport.zoomBy(1 / 1.4)}
          className="rounded p-1.5 text-slate-200 hover:bg-white/10"
          aria-label="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => viewerRef.current?.viewport.goHome()}
          className="rounded p-1.5 text-slate-200 hover:bg-white/10"
          aria-label="Reset view"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => viewerRef.current?.setFullScreen(!viewerRef.current.isFullPage())}
          className="rounded p-1.5 text-slate-200 hover:bg-white/10"
          aria-label="Toggle fullscreen"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {error ? (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/85 p-6 text-center text-xs text-slate-300">
          {error}
        </div>
      ) : null}
    </div>
  );
}
