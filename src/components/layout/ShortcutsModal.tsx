import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';

const GROUPS = [
  {
    title: 'Global',
    items: [
      { keys: '⌘K / Ctrl+K', label: 'Open command palette' },
      { keys: '?', label: 'Toggle keyboard shortcuts' },
      { keys: 'Esc', label: 'Close open dialog or cancel polygon' },
    ],
  },
  {
    title: 'Slide Viewer',
    items: [
      { keys: 'Scroll', label: 'Zoom around cursor' },
      { keys: 'Drag', label: 'Pan slide (Pan mode) or draw box (ROI mode)' },
      { keys: 'Click × 2', label: 'Measure µm distance (Ruler mode)' },
      { keys: 'Enter / Dbl-Click', label: 'Close manual annotation polygon' },
      { keys: 'Click', label: 'Drop bookmark pin (Pin mode)' },
    ],
  },
  {
    title: 'Review Queue',
    items: [
      { keys: 'J / K', label: 'Next / previous flagged instance' },
      { keys: 'A', label: 'Accept match' },
      { keys: 'S', label: 'Keep separate' },
      { keys: 'R', label: 'Reject artifact' },
      { keys: 'Ctrl+Z / ⌘Z', label: 'Undo last adjudication' },
    ],
  },
];

export function ShortcutsModal() {
  const { shortcutsOpen, setShortcutsOpen } = useResearch();

  if (!shortcutsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={() => setShortcutsOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-md border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShortcutsOpen(false)}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close shortcuts"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-100 px-5 py-3 dark:divide-slate-800">
          {GROUPS.map((group) => (
            <div key={group.title} className="py-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {group.title}
              </p>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-4 text-xs"
                  >
                    <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                    <kbd className="shrink-0 rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
