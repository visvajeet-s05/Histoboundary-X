import React, { useState } from 'react';
import { ArrowRight, Box, Layers, Microscope, Network, Play, SlidersHorizontal } from 'lucide-react';
import type { ModuleId } from '../../types/research';
import { HistologyScene3D, type SceneMode3D } from './HistologyScene3D';

export interface OpticalNucleusHeroProps {
  slidesCount: number;
  globalNuclei: number | null;
  seamsReconciled: number | null;
  benchmarksCount: number;
  reviewPending: number;
  engineConnected: boolean;
  sseConnected: boolean;
  latencyMs: number | null;
  onNavigate: (module: ModuleId) => void;
}

const SCENE_MODES: Array<{ id: SceneMode3D; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'organoid', label: '3D Organoid', icon: Box },
  { id: 'seam_slice', label: 'Seam Slice', icon: Layers },
  { id: 'graph_links', label: 'Graph Links', icon: Network },
];

/**
 * Astra-grade interactive 3D WebGL hero deck:
 *  - GPU Three.js instanced crystal organoid + luminous optical portal ring + laser seam plane
 *  - Drag-to-orbit 3D specimen with live mode switching (Organoid / Seam Slice / Graph Links)
 *  - Corner optical registration brackets, Space Grotesk typography, and hairline real-data telemetry bar
 */
export function OpticalNucleusHero({
  slidesCount,
  globalNuclei,
  seamsReconciled,
  benchmarksCount,
  reviewPending,
  engineConnected,
  sseConnected,
  latencyMs,
  onNavigate,
}: OpticalNucleusHeroProps) {
  const [sceneMode, setSceneMode] = useState<SceneMode3D>('organoid');

  const telemetry = [
    { label: 'SLIDES INDEXED', value: String(slidesCount).padStart(2, '0'), onClick: () => onNavigate('slides') },
    { label: 'GLOBAL NUCLEI', value: globalNuclei && globalNuclei > 0 ? globalNuclei.toLocaleString() : '—', onClick: () => onNavigate('viewer') },
    { label: 'SEAMS MERGED', value: seamsReconciled !== null && seamsReconciled > 0 ? seamsReconciled.toLocaleString() : '—', onClick: () => onNavigate('reconciliation') },
    { label: 'BENCHMARKS', value: String(benchmarksCount).padStart(2, '0'), onClick: () => onNavigate('experiments') },
    { label: 'REVIEW QUEUE', value: reviewPending > 0 ? String(reviewPending).padStart(2, '0') : '00', onClick: () => onNavigate('uncertainty') },
  ];

  return (
    <section className="hbx-hud-brackets relative overflow-hidden rounded-xl border border-teal-400/25 bg-[#02080C] text-white shadow-[0_30px_90px_-30px_rgba(0,0,0,0.92)]">
      {/* Subtle optical micro-grid backdrop */}
      <div className="hbx-reticle-grid pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />

      {/* Deep atmospheric teal + violet depth glows behind the WebGL stage */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(46% 68% at 72% 48%, rgba(20,184,166,0.22) 0%, rgba(14,116,144,0.08) 46%, transparent 76%), radial-gradient(32% 44% at 56% 24%, rgba(139,92,246,0.14) 0%, transparent 72%)',
        }}
        aria-hidden="true"
      />

      {/* Real interactive Three.js WebGL 3D scene */}
      <HistologyScene3D mode={sceneMode} />

      {/* Left legibility scrim (kept compact so the 3D scene breathes across the entire right/center) */}
      <div
        className="pointer-events-none absolute inset-y-0 left-0 w-[56%] bg-gradient-to-r from-[#02080C]/95 via-[#02080C]/62 to-transparent"
        aria-hidden="true"
      />

      {/* Top HUD bracket telemetry strip */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-teal-300/12 bg-[#02070A]/45 px-6 py-3 font-mono text-[10px] tracking-[0.16em] text-teal-200/80 uppercase backdrop-blur-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-2">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                engineConnected ? 'bg-teal-300 shadow-[0_0_10px_#5EEAD4]' : 'bg-amber-400'
              }`}
            />
            {engineConnected ? '[ ENGINE · ONLINE ]' : '[ ENGINE · OFFLINE ]'}
          </span>
          <span className="hidden text-slate-400 sm:inline">
            {sseConnected ? '[ TELEMETRY · LIVE ]' : '[ TELEMETRY · STANDBY ]'}
          </span>
          <span className="hidden text-cyan-300/80 md:inline">
            [ WEBGL 3D · DRAG TO ORBIT ]
          </span>
        </div>

        {/* Interactive 3D mode switcher */}
        <div className="flex items-center gap-1 rounded-full border border-teal-300/15 bg-[#02070A]/75 p-0.5">
          {SCENE_MODES.map((m) => {
            const Icon = m.icon;
            const active = sceneMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSceneMode(m.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[9.5px] font-medium tracking-[0.1em] uppercase transition-all ${
                  active
                    ? 'bg-teal-400/20 text-teal-100 shadow-[inset_0_0_0_1px_rgba(94,234,212,0.45)]'
                    : 'text-slate-400 hover:text-teal-200'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            );
          })}
          {latencyMs !== null ? (
            <span className="hidden pl-2 pr-2 text-slate-500 tabular-nums lg:inline">
              {latencyMs}ms
            </span>
          ) : null}
        </div>
      </div>

      {/* Main monumental hero content (pointer-events-none wrapper so empty space lets user drag-orbit 3D!) */}
      <div className="pointer-events-none relative z-10 flex min-h-[340px] flex-col justify-center px-6 py-10 sm:px-9 lg:min-h-[378px] lg:py-12">
        <div className="pointer-events-auto max-w-lg">
          <p className="inline-flex items-center gap-2 font-mono text-[10.5px] tracking-[0.22em] text-teal-300/90 uppercase">
            <span className="h-px w-5 bg-teal-400/60" />
            Computational Pathology · 3D Workstation
          </p>
          <h1 className="mt-3 font-display text-4xl font-light tracking-[0.06em] text-white sm:text-5xl lg:text-[48px] lg:leading-[1.04]">
            HISTO<span className="font-semibold text-teal-200">BOUNDARY</span>
            <span className="text-teal-400">-X</span>
          </h1>
          <p className="mt-4 max-w-md text-sm font-light leading-relaxed text-slate-300/95">
            Uncertainty-aware cross-tile instance reconciliation for scalable whole-slide nuclei
            segmentation — uniting bipartite matching, seam continuity fusion, and abstention gates.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('viewer')}
              className="hbx-cta-glow inline-flex items-center gap-2 rounded-full bg-teal-400 px-5 py-2.5 text-xs font-semibold tracking-wide text-[#031317] transition-all hover:bg-teal-300"
            >
              <Microscope className="h-3.5 w-3.5" />
              Open Slide Viewer
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('segmentation')}
              className="inline-flex items-center gap-2 rounded-full border border-teal-200/25 bg-[#041218]/65 px-4 py-2.5 text-xs font-medium text-teal-50 backdrop-blur-md transition-colors hover:border-teal-300/55 hover:bg-teal-400/10"
            >
              <Play className="h-3 w-3 text-teal-300" />
              Run Pipeline
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reconciliation')}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#041218]/55 px-4 py-2.5 text-xs font-medium text-slate-200 backdrop-blur-md transition-colors hover:border-cyan-300/45 hover:text-white"
            >
              <SlidersHorizontal className="h-3 w-3 text-cyan-300" />
              Stitching Tuner
            </button>
          </div>
        </div>

        {/* Active 3D mode micro-caption anchored bottom-right */}
        <div className="pointer-events-none absolute right-6 bottom-4 hidden rounded border border-teal-300/20 bg-[#02080C]/70 px-3 py-1.5 font-mono text-[10px] tracking-[0.12em] text-teal-200/80 uppercase backdrop-blur-md lg:block">
          {sceneMode === 'organoid'
            ? '460-Instance 3D Nuclei Shell · Aperture Reticle'
            : sceneMode === 'seam_slice'
            ? 'Cross-Tile Boundary Plane Split · Seam Offset Active'
            : 'Bipartite Cross-Tile Reconciliation Filaments'}
        </div>
      </div>

      {/* Bottom translucent hairline telemetry bar */}
      <div className="relative z-10 grid grid-cols-2 divide-y divide-teal-200/10 border-t border-teal-300/15 bg-[#02070A]/78 backdrop-blur-md sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
        {telemetry.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            className="group px-5 py-3.5 text-left transition-colors hover:bg-teal-400/[0.07]"
          >
            <p className="font-display text-2xl font-medium tracking-tight text-white tabular-nums transition-colors group-hover:text-teal-200">
              {item.value}
            </p>
            <p className="mt-0.5 font-mono text-[10px] tracking-[0.16em] text-slate-400 uppercase group-hover:text-teal-300/85">
              {item.label}
            </p>
          </button>
        ))}
      </div>
    </section>
  );
}
