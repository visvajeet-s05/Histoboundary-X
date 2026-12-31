import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Download,
  FlaskConical,
  GitMerge,
  Keyboard,
  Layers,
  LayoutDashboard,
  Menu,
  Microscope,
  Moon,
  ScanSearch,
  Search,
  Server,
  Sun,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import type { ModuleId } from '../../types/research';
import { cn } from '../common/UI';
import { BackendModal } from './BackendModal';
import { CommandPalette } from './CommandPalette';
import { JobsDrawer } from './JobsDrawer';
import { ShortcutsModal } from './ShortcutsModal';
import { ToastStack } from './ToastStack';

interface NavGroup {
  label: string;
  items: Array<{ id: ModuleId; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
      { id: 'slides', label: 'Slides & Data', icon: Upload },
      { id: 'viewer', label: 'Slide Viewer', icon: Microscope },
    ],
  },
  {
    label: 'Pipeline',
    items: [
      { id: 'segmentation', label: 'Segmentation', icon: ScanSearch },
      { id: 'reconciliation', label: 'Reconciliation', icon: GitMerge },
      { id: 'boundaries', label: 'Boundaries', icon: Layers },
      { id: 'uncertainty', label: 'Review Queue', icon: AlertCircle },
    ],
  },
  {
    label: 'Evaluation',
    items: [
      { id: 'experiments', label: 'Experiments', icon: FlaskConical },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'exports', label: 'Exports & API', icon: Download },
    ],
  },
];

const MODULE_LABELS: Record<ModuleId, string> = {
  dashboard: 'Overview',
  slides: 'Slides & Data',
  viewer: 'Slide Viewer',
  segmentation: 'Segmentation',
  reconciliation: 'Reconciliation',
  boundaries: 'Boundaries',
  uncertainty: 'Review Queue',
  experiments: 'Experiments',
  analytics: 'Analytics',
  exports: 'Exports & API',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    activeModule,
    setActiveModule,
    systemStatus,
    sseConnected,
    setBackendModalOpen,
    slides,
    activeSlideId,
    setActiveSlideId,
    activeSlide,
    theme,
    toggleTheme,
    setCommandPaletteOpen,
    setShortcutsOpen,
    setJobsDrawerOpen,
    jobs,
    analyzingSlideId,
    analysisProgress,
    presence,
    sessionId,
  } = useResearch();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [presenceOpen, setPresenceOpen] = useState(false);

  const handleSelectModule = (id: ModuleId) => {
    setActiveModule(id);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#030A0E] text-slate-200">
      {/* Brand mark with glowing optical aperture ring */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-teal-300/10 px-5">
        <button
          type="button"
          onClick={() => handleSelectModule('dashboard')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
        >
          <span className="relative flex h-7 w-7 items-center justify-center rounded-full border border-teal-300/60 bg-teal-400/10 font-mono text-xs font-semibold text-teal-200 shadow-[0_0_16px_-2px_rgba(45,212,191,0.55)]">
            H
          </span>
          <span className="whitespace-nowrap font-display text-[13px] font-semibold tracking-[0.06em] text-white uppercase">
            Histo<span className="text-teal-300">Boundary</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation groups */}
      <nav
        aria-label="Workstation modules"
        className="sidebar-scroll flex-1 overflow-y-auto px-3 py-4 space-y-6"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-2.5 pb-2 font-mono text-[10px] font-medium tracking-[0.16em] text-teal-200/45 uppercase">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectModule(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 whitespace-nowrap',
                        active
                          ? 'bg-teal-400/[0.11] font-medium text-teal-50 shadow-[inset_2px_0_0_#2DD4BF]'
                          : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          active ? 'text-teal-400' : 'text-slate-400'
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Active slide quick preview */}
      {activeSlide ? (
        <div className="shrink-0 border-t border-teal-300/10 p-3">
          <button
            type="button"
            onClick={() => handleSelectModule('viewer')}
            className="group flex w-full items-center gap-2.5 rounded-lg border border-teal-300/15 bg-[#061319]/90 p-2 text-left transition-all hover:border-teal-300/45 hover:bg-[#091c24]"
          >
            <div className="h-10 w-12 shrink-0 overflow-hidden rounded border border-teal-300/15 bg-slate-950">
              {activeSlide.thumbnailUrl ? (
                <img
                  src={activeSlide.thumbnailUrl}
                  alt={activeSlide.displayName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center font-mono text-[10px] text-teal-300/70">
                  {activeSlide.format}
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium text-teal-50">
                {activeSlide.displayName}
              </p>
              <p className="truncate font-mono text-[10px] text-slate-400 tabular-nums">
                {activeSlide.metadata.widthPx && activeSlide.metadata.heightPx
                  ? `${activeSlide.metadata.widthPx}×${activeSlide.metadata.heightPx}`
                  : activeSlide.format}
                {activeSlide.metadata.magnification ? ` · ${activeSlide.metadata.magnification}x` : ''}
              </p>
            </div>
          </button>
        </div>
      ) : null}

      {/* Bottom utility actions + backend connection control */}
      <div className="shrink-0 space-y-2 border-t border-teal-300/10 p-3">
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center justify-center gap-1 rounded-md border border-teal-300/12 bg-[#061319] px-2 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-teal-300/35 hover:text-teal-100"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-teal-300" /> : <Moon className="h-3.5 w-3.5" />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <button
            type="button"
            onClick={() => setJobsDrawerOpen(true)}
            className="flex items-center justify-center gap-1 rounded-md border border-teal-300/12 bg-[#061319] px-2 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-teal-300/35 hover:text-teal-100"
            title="Open job queue"
          >
            <Activity className="h-3.5 w-3.5 text-cyan-300" />
            <span className="tabular-nums">{jobs.length > 0 ? jobs.length : 'Jobs'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            className="flex items-center justify-center gap-1 rounded-md border border-teal-300/12 bg-[#061319] px-2 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-teal-300/35 hover:text-teal-100"
            title="Keyboard shortcuts (?)"
          >
            <Keyboard className="h-3.5 w-3.5" />
            <span>?</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => setBackendModalOpen(true)}
          className="flex w-full items-center justify-between rounded-lg border border-teal-300/15 bg-[#061319] px-3 py-2.5 text-left transition-all hover:border-teal-300/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Server
              className={cn(
                'h-4 w-4 shrink-0',
                systemStatus.connected ? 'text-teal-300' : 'text-slate-400'
              )}
            />
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-teal-50">Live Compute Engine</p>
              <p className="flex items-center gap-1.5 truncate font-mono text-[10px] text-slate-400">
                {sseConnected ? (
                  <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-teal-300 shadow-[0_0_8px_#5EEAD4]" aria-hidden="true" />
                ) : null}
                {systemStatus.connected ? (sseConnected ? 'STREAMING · READY' : 'CONNECTED') : 'OFFLINE'}
              </p>
            </div>
          </div>
          <Activity
            className={cn(
              'h-3.5 w-3.5 shrink-0',
              systemStatus.connected ? 'text-teal-300' : 'text-slate-500'
            )}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );

  return (
    <div className="hbx-ambient-bg flex h-screen w-full overflow-hidden text-slate-900 dark:text-slate-100">
      {/* Desktop persistent sidebar */}
      <aside className="hidden h-full w-[236px] shrink-0 border-r border-teal-300/12 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over sidebar */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-[264px] max-w-[85vw]">{sidebarContent}</aside>
        </div>
      ) : null}

      {/* Main workstation column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean single-row glass top header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 backdrop-blur-md lg:px-6 dark:border-teal-300/10 dark:bg-[#040C11]/80">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden whitespace-nowrap text-slate-400 sm:inline">
                HistoBoundary-X
              </span>
              <span className="hidden text-slate-300 sm:inline dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                {MODULE_LABELS[activeModule]}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="hidden items-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:bg-slate-100 sm:flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700"
              title="Command palette (⌘K / Ctrl+K)"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Jump...</span>
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[10px] text-slate-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400">
                ⌘K
              </kbd>
            </button>

            {slides.length > 0 ? (
              <label className="hidden items-center gap-2 md:flex">
                <span className="sr-only">Active slide</span>
                <select
                  value={activeSlideId ?? ''}
                  onChange={(e) => setActiveSlideId(e.target.value || null)}
                  className="max-w-[220px] truncate rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {slides.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setPresenceOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Active reviewers in workspace"
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    sseConnected ? 'bg-emerald-500' : 'bg-slate-400'
                  )}
                  aria-hidden="true"
                />
                <Users className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <span className="font-mono text-[11px] tabular-nums">
                  {Math.max(1, presence.length)} online
                </span>
              </button>
              {presenceOpen ? (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setPresenceOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 z-40 mt-1.5 w-64 rounded-md border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                    <div className="flex items-center justify-between border-b border-slate-100 px-2 pb-1.5 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <span>Live Presence</span>
                      <span className="font-mono">{sseConnected ? 'SSE active' : 'Offline'}</span>
                    </div>
                    <ul className="mt-1.5 max-h-56 space-y-1 overflow-y-auto">
                      {presence.length === 0 ? (
                        <li className="px-2 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          You ({MODULE_LABELS[activeModule]})
                        </li>
                      ) : (
                        presence.map((peer) => {
                          const slideName = peer.activeSlideId
                            ? slides.find((s) => s.id === peer.activeSlideId)?.displayName ?? peer.activeSlideId
                            : 'No slide';
                          const isSelf = peer.sessionId === sessionId;
                          return (
                            <li
                              key={peer.sessionId}
                              className="rounded px-2 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                                  {peer.label}
                                  {isSelf ? ' (you)' : ''}
                                </span>
                                <span className="shrink-0 font-mono text-[10px] text-teal-700 dark:text-teal-400">
                                  {peer.activeModule}
                                </span>
                              </div>
                              <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                                {slideName}
                              </p>
                            </li>
                          );
                        })
                      )}
                    </ul>
                  </div>
                </>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setActiveModule('slides')}
              className="hbx-cta-glow shrink-0 whitespace-nowrap rounded-full bg-[#0F766E] px-4 py-1.5 text-xs font-semibold text-white transition-all hover:bg-[#115E59] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 dark:bg-teal-400 dark:text-[#031317] dark:hover:bg-teal-300"
            >
              Upload Slide
            </button>
          </div>
        </header>

        {/* Live processing ribbon shown strictly during real-time analysis */}
        {analyzingSlideId && analysisProgress ? (
          <div className="shrink-0 border-b border-teal-200/80 bg-teal-50/90 px-4 py-1.5 text-[11px] text-teal-950 lg:px-6 dark:border-teal-800/60 dark:bg-teal-950/60 dark:text-teal-100">
            <div className="flex items-center justify-between gap-3">
              <span className="truncate font-medium">{analysisProgress.stage}</span>
              <span className="shrink-0 font-mono tabular-nums">
                {analysisProgress.nucleiSoFar} nuclei · {analysisProgress.progressPct}%
              </span>
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-teal-200/70 dark:bg-teal-900/70">
              <div
                className="h-full bg-[#0F766E] transition-all duration-150 dark:bg-teal-400"
                style={{ width: `${analysisProgress.progressPct}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Active module viewport */}
        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-5 lg:px-6">{children}</main>
      </div>

      <BackendModal />
      <CommandPalette />
      <ShortcutsModal />
      <JobsDrawer />
      <ToastStack />
    </div>
  );
}
