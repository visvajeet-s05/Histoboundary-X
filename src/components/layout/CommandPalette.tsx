import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Microscope,
  Moon,
  ScanSearch,
  Search,
  Server,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import type { ModuleId } from '../../types/research';
import { cn } from '../common/UI';

interface PaletteAction {
  id: string;
  group: 'Modules' | 'Slides' | 'Actions';
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  onRun: () => void;
}

const MODULE_ITEMS: Array<{
  id: ModuleId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Overview', hint: 'Workstation home', icon: LayoutDashboard },
  { id: 'slides', label: 'Slides & Data', hint: 'Upload & filter slides', icon: Upload },
  { id: 'viewer', label: 'Slide Viewer', hint: 'Microscope canvas', icon: Microscope },
  { id: 'segmentation', label: 'Segmentation', hint: 'Tiling & models', icon: ScanSearch },
  { id: 'reconciliation', label: 'Reconciliation', hint: 'Cross-tile matching', icon: GitMerge },
  { id: 'boundaries', label: 'Boundaries', hint: 'Seam refinement', icon: Layers },
  { id: 'uncertainty', label: 'Review Queue', hint: 'Adjudication & crops', icon: AlertCircle },
  { id: 'experiments', label: 'Experiments', hint: 'Runs & diff compare', icon: FlaskConical },
  { id: 'analytics', label: 'Analytics', hint: 'Curves & seam calc', icon: BarChart3 },
  { id: 'exports', label: 'Exports & API', hint: 'GeoJSON & reports', icon: Download },
];

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveModule,
    slides,
    setActiveSlideId,
    theme,
    toggleTheme,
    setBackendModalOpen,
    setJobsDrawerOpen,
    setShortcutsOpen,
  } = useResearch();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const actions = useMemo<PaletteAction[]>(() => {
    const close = () => setCommandPaletteOpen(false);
    const items: PaletteAction[] = [
      ...MODULE_ITEMS.map((m) => ({
        id: `mod-${m.id}`,
        group: 'Modules' as const,
        label: m.label,
        hint: m.hint,
        icon: m.icon,
        onRun: () => {
          setActiveModule(m.id);
          close();
        },
      })),
      ...slides.map((s) => ({
        id: `slide-${s.id}`,
        group: 'Slides' as const,
        label: s.displayName,
        hint: `${s.format}${s.organ ? ` · ${s.organ}` : ''}`,
        icon: Microscope,
        onRun: () => {
          setActiveSlideId(s.id);
          setActiveModule('viewer');
          close();
        },
      })),
      {
        id: 'act-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Microscope Mode',
        hint: 'Toggle theme',
        icon: theme === 'dark' ? Sun : Moon,
        onRun: () => {
          toggleTheme();
          close();
        },
      },
      {
        id: 'act-backend',
        group: 'Actions',
        label: 'Compute Engine & Server',
        hint: 'Live status & GPU URL',
        icon: Server,
        onRun: () => {
          setBackendModalOpen(true);
          close();
        },
      },
      {
        id: 'act-jobs',
        group: 'Actions',
        label: 'Open Job Queue Monitor',
        hint: 'Batch tasks',
        icon: Activity,
        onRun: () => {
          setJobsDrawerOpen(true);
          close();
        },
      },
      {
        id: 'act-shortcuts',
        group: 'Actions',
        label: 'Keyboard Shortcuts',
        hint: '?',
        icon: Keyboard,
        onRun: () => {
          setShortcutsOpen(true);
          close();
        },
      },
    ];

    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        (a.hint?.toLowerCase().includes(q) ?? false)
    );
  }, [
    query,
    slides,
    theme,
    setActiveModule,
    setActiveSlideId,
    toggleTheme,
    setBackendModalOpen,
    setJobsDrawerOpen,
    setShortcutsOpen,
    setCommandPaletteOpen,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (actions.length ? (prev + 1) % actions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        actions.length ? (prev - 1 + actions.length) % actions.length : 0
      );
    } else if (e.key === 'Enter' && actions[selectedIndex]) {
      e.preventDefault();
      actions[selectedIndex].onRun();
    } else if (e.key === 'Escape') {
      setCommandPaletteOpen(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 px-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-md border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-700">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Jump to module, slide, or action..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-1.5">
          {actions.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching commands or slides.
            </p>
          ) : (
            actions.map((action, idx) => {
              const Icon = action.icon;
              const selected = idx === selectedIndex;
              return (
                <button
                  key={action.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={action.onRun}
                  className={cn(
                    'flex w-full items-center justify-between rounded px-3 py-2 text-left text-xs transition-colors',
                    selected
                      ? 'bg-teal-50 text-teal-900 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={cn(
                        'h-3.5 w-3.5 shrink-0',
                        selected ? 'text-teal-700 dark:text-teal-400' : 'text-slate-400'
                      )}
                    />
                    <span className="truncate font-medium">{action.label}</span>
                  </span>
                  <span className="ml-3 shrink-0 font-mono text-[10px] text-slate-400">
                    {action.group === 'Slides' ? action.hint : action.hint ?? action.group}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3.5 py-2 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
          <span>↑↓ Navigate · Enter Select</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}
