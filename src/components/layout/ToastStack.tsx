import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useResearch } from '../../context/ResearchContext';
import type { ToastNotification } from '../../types/research';

const TONE_STYLES: Record<
  ToastNotification['tone'],
  { wrap: string; icon: React.ComponentType<{ className?: string }>; iconColor: string }
> = {
  teal: {
    wrap: 'border-teal-600/30 bg-white dark:border-teal-500/40 dark:bg-slate-900',
    icon: CheckCircle2,
    iconColor: 'text-teal-600 dark:text-teal-400',
  },
  amber: {
    wrap: 'border-amber-500/40 bg-white dark:border-amber-500/40 dark:bg-slate-900',
    icon: AlertTriangle,
    iconColor: 'text-amber-600 dark:text-amber-400',
  },
  red: {
    wrap: 'border-red-500/40 bg-white dark:border-red-500/40 dark:bg-slate-900',
    icon: XCircle,
    iconColor: 'text-red-600 dark:text-red-400',
  },
  info: {
    wrap: 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900',
    icon: Info,
    iconColor: 'text-slate-500 dark:text-slate-400',
  },
};

export function ToastStack() {
  const { toasts, dismissToast } = useResearch();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-xs flex-col gap-2"
    >
      {toasts.map((toast) => {
        const style = TONE_STYLES[toast.tone] ?? TONE_STYLES.info;
        const Icon = style.icon;
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-md border px-3.5 py-2.5 shadow-lg ${style.wrap}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-slate-900 dark:text-slate-100">{toast.title}</p>
              {toast.message ? (
                <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
                  {toast.message}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
