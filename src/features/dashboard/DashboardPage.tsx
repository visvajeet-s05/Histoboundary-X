import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  GitMerge,
  Loader2,
  Microscope,
  Play,
  RefreshCw,
  Server,
  Upload,
} from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import type { ModuleId } from '../../types/research';
import {
  Button,
  ReliabilityLabel,
  SectionTitle,
  Surface,
  cn,
  formatNum,
} from '../../components/common/UI';
import { TiltCard } from '../../components/common/TiltCard';
import { OpticalNucleusHero } from '../../components/hero/OpticalNucleusHero';
import { formatBytes } from '../../services/uploadService';

export function DashboardPage() {
  const {
    systemStatus,
    sseConnected,
    checkingConnection,
    refreshConnection,
    setBackendModalOpen,
    slides,
    activeSlideId,
    setActiveSlideId,
    artifactSummaries,
    activeArtifacts,
    experiments,
    adjudications,
    activities,
    setActiveModule,
    setSelectedInstanceId,
    analyzingSlideId,
    runAnalysisForSlide,
  } = useResearch();

  const instances = activeArtifacts.instances;
  const reviewQueue = instances
    .filter((i) => i.reliabilityState === 'uncertain' || i.reliabilityState === 'rejected')
    .slice(0, 6);
  const reviewedCount = instances.filter(
    (i) => Boolean(adjudications[i.globalInstanceId ?? i.localInstanceId])
  ).length;
  const servicesList = Object.values(systemStatus.services);

  const summaryList = Object.values(artifactSummaries);
  const totalDetectedGlobal = summaryList.reduce((s, a) => s + a.globalCount, 0);
  const totalSeamMatches = summaryList.reduce(
    (s, a) => s + a.duplicatesRemoved + a.fragmentsReconciled,
    0
  );
  const analyzedCount = summaryList.length;

  const openInModule = (slideId: string, target: ModuleId) => {
    setActiveSlideId(slideId);
    setActiveModule(target);
  };

  return (
    <div className="mx-auto max-w-[1460px] space-y-6">
      <OpticalNucleusHero
        slidesCount={slides.length}
        globalNuclei={totalDetectedGlobal > 0 ? totalDetectedGlobal : null}
        seamsReconciled={analyzedCount > 0 ? totalSeamMatches : null}
        benchmarksCount={experiments.length}
        reviewPending={reviewQueue.length}
        engineConnected={systemStatus.connected}
        sseConnected={sseConnected}
        latencyMs={systemStatus.latencyMs}
        onNavigate={setActiveModule}
      />

      {/* Quick utility strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <p className="font-mono text-[11px] tracking-wider text-slate-500 uppercase dark:text-teal-200/60">
          {analyzedCount} of {slides.length} slides analyzed · {instances.length > 0 ? `${reviewedCount}/${instances.length} reviewed on active slide` : 'Select a slide to inspect'}
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => void refreshConnection()}
            disabled={checkingConnection}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingConnection ? 'animate-spin' : ''}`} />
            Sync Engine
          </Button>
          <Button variant="secondary" onClick={() => setActiveModule('slides')}>
            <Upload className="h-3.5 w-3.5" />
            Upload Slide
          </Button>
          <Button variant="primary" onClick={() => setActiveModule('viewer')}>
            <Microscope className="h-3.5 w-3.5" />
            Viewer
          </Button>
        </div>
      </div>

      {/* Luminous 5-Stage Research Pipeline Architecture Rail */}
      <Surface className="relative overflow-hidden px-5 py-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-400 shadow-[0_0_8px_#2DD4BF]" aria-hidden="true" />
            <span className="font-mono text-[10px] font-medium tracking-[0.18em] text-slate-600 uppercase dark:text-teal-200/80">
              End-to-End WSI Pipeline
            </span>
          </div>
          <span className="font-mono text-[10px] tracking-wider text-slate-500 dark:text-slate-400">
            {analyzedCount}/{slides.length} slides processed · real-time state
          </span>
        </div>
        <div className="relative">
          <div className="pointer-events-none absolute top-[18px] right-4 left-4 hidden h-px overflow-hidden bg-slate-200 md:block dark:bg-teal-300/15">
            <div className="hbx-rail-pulse" />
          </div>
          <div className="relative grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
            {([
              { step: '01', name: 'Ingest', module: 'slides' as ModuleId, ready: slides.length > 0, metric: `${slides.length} slides` },
              { step: '02', name: 'Tile Grid', module: 'viewer' as ModuleId, ready: slides.length > 0, metric: 'SVS · DICOM · ROI' },
              { step: '03', name: 'Segment', module: 'segmentation' as ModuleId, ready: analyzedCount > 0, metric: analyzedCount > 0 ? `${analyzedCount} live` : 'Pending' },
              { step: '04', name: 'Reconcile', module: 'reconciliation' as ModuleId, ready: totalSeamMatches > 0, metric: totalSeamMatches > 0 ? `${totalSeamMatches} merged` : 'Ready' },
              { step: '05', name: 'Screen', module: 'uncertainty' as ModuleId, ready: instances.length > 0, metric: instances.length > 0 ? `${reviewQueue.length} flagged` : 'Standby' },
            ]).map((st) => (
              <button
                key={st.step}
                type="button"
                onClick={() => setActiveModule(st.module)}
                className="group flex flex-col items-start rounded-md border border-transparent p-1.5 text-left transition-colors hover:border-teal-300/25 hover:bg-teal-400/[0.05] md:items-center md:text-center"
              >
                <span
                  className={cn(
                    'flex h-8 w-8 items-center justify-center rounded-full border font-mono text-[10px] font-semibold transition-all',
                    st.ready
                      ? 'border-teal-500/50 bg-teal-50 text-teal-800 dark:border-teal-300/60 dark:bg-[#062127] dark:text-teal-200 dark:shadow-[0_0_16px_-3px_rgba(45,212,191,0.55)]'
                      : 'border-slate-300 bg-white text-slate-500 dark:border-slate-700 dark:bg-[#040E13] dark:text-slate-400'
                  )}
                >
                  {st.step}
                </span>
                <span className="mt-2 font-display text-xs font-medium text-slate-900 group-hover:text-teal-700 dark:text-slate-100 dark:group-hover:text-teal-200">
                  {st.name}
                </span>
                <span className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                  {st.metric}
                </span>
              </button>
            ))}
          </div>
        </div>
      </Surface>

      {/* Slide Tray — Image-First Live Cases */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-400 shadow-[0_0_8px_#2DD4BF]" aria-hidden="true" />
            <h2 className="font-display text-sm font-medium tracking-wider text-slate-900 uppercase dark:text-teal-50">
              Slide Tray
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveModule('slides')}
            className="inline-flex items-center gap-1 font-mono text-[11px] font-medium tracking-wide text-teal-800 uppercase hover:underline dark:text-teal-300"
          >
            Open library
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {slides.length === 0 ? (
          <Surface className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No slides loaded</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Upload an H&amp;E image to run live stain deconvolution and cross-tile reconciliation.
            </p>
            <Button variant="primary" className="mt-3" onClick={() => setActiveModule('slides')}>
              Upload Slide
            </Button>
          </Surface>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {slides.slice(0, 6).map((slide) => {
              const isSelected = slide.id === activeSlideId;
              const isAnalyzing = analyzingSlideId === slide.id;
              const sum = artifactSummaries[slide.id];
              const dims =
                slide.metadata.widthPx && slide.metadata.heightPx
                  ? `${slide.metadata.widthPx} × ${slide.metadata.heightPx} px`
                  : 'Dimensions pending';
              return (
                <TiltCard
                  key={slide.id}
                  intensity={4}
                  className={cn(
                    'group transition-colors duration-200',
                    isSelected
                      ? 'border-teal-400/60 ring-1 ring-teal-400/30 dark:shadow-[0_0_32px_-10px_rgba(45,212,191,0.5)]'
                      : 'hover:border-slate-300 dark:hover:border-teal-300/40'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => openInModule(slide.id, 'viewer')}
                    className="relative block h-44 w-full overflow-hidden bg-[#02070A] text-left"
                  >
                    {slide.thumbnailUrl ? (
                      <img
                        src={slide.thumbnailUrl}
                        alt={slide.displayName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover opacity-90 transition-all duration-300 group-hover:scale-[1.04] group-hover:opacity-100"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center font-mono text-xs text-slate-400">
                        {slide.format} · No preview
                      </div>
                    )}
                    {/* Precision reticle corner ticks on hover */}
                    <span className="pointer-events-none absolute top-2.5 left-2.5 rounded border border-teal-200/30 bg-[#030A0E]/75 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.14em] text-teal-200 uppercase backdrop-blur-xs">
                      {slide.format}
                    </span>
                    {sum ? (
                      <span className="pointer-events-none absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded border border-emerald-400/35 bg-[#030A0E]/80 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.12em] text-emerald-300 uppercase backdrop-blur-xs">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        Analyzed
                      </span>
                    ) : null}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#03080B]/95 via-[#03080B]/50 to-transparent px-4 pb-3 pt-10">
                      <p className="truncate font-display text-sm font-medium text-white">{slide.displayName}</p>
                      <p className="mt-0.5 font-mono text-[10px] tracking-wider text-teal-200/80 tabular-nums">
                        {dims}
                        {slide.metadata.magnification ? ` · ${slide.metadata.magnification}x` : ''}
                        {slide.organ ? ` · ${slide.organ.toUpperCase()}` : ''}
                      </p>
                    </div>
                  </button>

                  <div className="space-y-2.5 px-4 py-3 text-xs">
                    <p className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
                      {sum
                        ? `${sum.globalCount} nuclei · ${sum.duplicatesRemoved + sum.fragmentsReconciled} merged${sum.tissueCoverageRatio !== null ? ` · ${Math.round(sum.tissueCoverageRatio * 100)}% tissue` : ''}`
                        : `${formatBytes(slide.metadata.fileSizeBytes)} · Not yet analyzed`}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isAnalyzing || !slide.imageUrl}
                        onClick={() => {
                          setActiveSlideId(slide.id);
                          void runAnalysisForSlide(slide.id);
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-teal-600/30 bg-teal-50 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-300/30 dark:bg-teal-400/10 dark:text-teal-200 dark:hover:bg-teal-400/20"
                      >
                        {isAnalyzing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                        {sum ? 'Re-run' : 'Analyze'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openInModule(slide.id, 'viewer')}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-teal-300/15 dark:bg-white/[0.03] dark:text-slate-200 dark:hover:border-teal-300/35 dark:hover:text-white"
                      >
                        <Eye className="h-3 w-3" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => openInModule(slide.id, 'reconciliation')}
                        className="inline-flex items-center justify-center rounded-full border border-slate-200 p-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-teal-300/15 dark:bg-white/[0.03] dark:text-teal-200 dark:hover:border-teal-300/35"
                        title="Open cross-tile reconciliation"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </TiltCard>
              );
            })}
          </div>
        )}
      </section>

      {/* Operational Split: Priority Review Queue + Live Engine Subsystems */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Surface className="lg:col-span-2">
          <SectionTitle
            title="Flagged Seam Instances"
            subtitle="Real-time uncertainty screening from Hematoxylin stability and Python reconciliation"
            action={
              <button
                type="button"
                onClick={() => setActiveModule('uncertainty')}
                className="whitespace-nowrap text-xs font-medium text-teal-800 hover:underline dark:text-teal-400"
              >
                Open review queue
              </button>
            }
          />
          {reviewQueue.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {analyzingSlideId
                ? 'Analyzing slide pixels and reconciling cross-tile seams...'
                : 'No uncertain or rejected nuclei flagged on the active slide.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-mono text-[10px] font-medium tracking-[0.12em] text-slate-500 uppercase dark:border-teal-300/12 dark:bg-[#02070A]/65 dark:text-teal-200/60">
                    <th className="px-5 py-2.5">Instance</th>
                    <th className="px-3 py-2.5">Tiles</th>
                    <th className="px-3 py-2.5">Reliability</th>
                    <th className="px-3 py-2.5 text-right">Seg U</th>
                    <th className="px-3 py-2.5 text-right">Assoc U</th>
                    <th className="px-3 py-2.5 text-right">Bnd U</th>
                    <th className="px-5 py-2.5">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-teal-300/[0.07]">
                  {reviewQueue.map((inst) => {
                    const key = inst.globalInstanceId ?? inst.localInstanceId;
                    const adj = adjudications[key];
                    return (
                      <tr
                        key={inst.localInstanceId}
                        onClick={() => {
                          setSelectedInstanceId(key);
                          setActiveModule('uncertainty');
                        }}
                        className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <td className="px-5 py-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {key}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                          {inst.originTileIds.join(', ')}
                        </td>
                        <td className="px-3 py-2.5">
                          <ReliabilityLabel state={inst.reliabilityState} />
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 dark:text-slate-200">
                          {formatNum(inst.segmentationUncertainty, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 dark:text-slate-200">
                          {formatNum(inst.associationUncertainty, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 dark:text-slate-200">
                          {formatNum(inst.boundaryUncertainty, 2)}
                        </td>
                        <td className="px-5 py-2.5 text-slate-600 dark:text-slate-400">
                          {adj ? adj.decision.replace('_', ' ') : 'Pending'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Surface>

        <div className="space-y-5">
          <Surface>
            <SectionTitle
              title="Compute Subsystems"
              action={
                <button
                  type="button"
                  onClick={() => setBackendModalOpen(true)}
                  className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-teal-800 hover:underline dark:text-teal-400"
                >
                  <Server className="h-3 w-3" />
                  Settings
                </button>
              }
            />
            <ul className="divide-y divide-slate-100 text-xs dark:divide-teal-300/[0.08]">
              {servicesList.map((svc) => (
                <li key={svc.name} className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {svc.name}
                    </p>
                    <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {svc.detail}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1 text-[11px] font-medium',
                      svc.available ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                    )}
                  >
                    {svc.available ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    {svc.available ? 'Live' : 'Offline'}
                  </span>
                </li>
              ))}
            </ul>
          </Surface>

          <Surface>
            <SectionTitle title="Live Event Stream" />
            {activities.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No server events yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs dark:divide-teal-300/[0.08]">
                {activities.slice(0, 5).map((act) => (
                  <li key={act.id} className="px-4 py-2.5">
                    <p className="line-clamp-2 leading-snug text-slate-800 dark:text-slate-200">
                      {act.message}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-slate-400 tabular-nums">
                      {new Date(act.timestamp).toLocaleTimeString()} · {act.category}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Surface>
        </div>
      </div>
    </div>
  );
}
