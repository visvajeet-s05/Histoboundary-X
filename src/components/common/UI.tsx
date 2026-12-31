import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  ServerOff,
  XCircle,
} from 'lucide-react';
import type { AssociationDecision, JobState, ReliabilityState } from '../../types/research';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  index?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 border-b border-slate-200 pb-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-teal-300/12">
      <div className="min-w-0">
        <h1 className="font-display text-lg font-medium tracking-[0.01em] text-slate-900 sm:text-xl [text-wrap:balance] dark:text-white">
          {title}
        </h1>
        {description ? (
          <p className="mt-0.5 max-w-2xl truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export function Surface({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'hbx-glass rounded-lg border border-slate-200 bg-white dark:border-teal-300/[0.11] dark:bg-[#061116]/80',
        className
      )}
    >
      {children}
    </div>
  );
}

export function SectionTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-teal-300/10">
      <div>
        <h2 className="font-display text-sm font-medium tracking-wide text-slate-900 dark:text-teal-50">{title}</h2>
        {subtitle ? (
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function MetricReadout({
  label,
  value,
  unit,
  detail,
}: {
  label: string;
  value: string | number | null;
  unit?: string;
  detail?: string;
}) {
  const isMissing = value === null || value === undefined || value === '';
  return (
    <div className="px-5 py-4">
      <p className="font-mono text-[10px] font-medium tracking-[0.12em] text-slate-500 uppercase dark:text-teal-200/60">{label}</p>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className="font-display text-2xl font-medium tracking-tight text-slate-900 tabular-nums dark:text-white">
          {isMissing ? '—' : value}
        </span>
        {!isMissing && unit ? (
          <span className="font-mono text-xs text-slate-500 dark:text-teal-300/70">{unit}</span>
        ) : null}
      </div>
      {detail ? <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{detail}</p> : null}
    </div>
  );
}

export function ReliabilityLabel({ state }: { state: ReliabilityState }) {
  if (state === 'reliable') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Reliable
      </span>
    );
  }
  if (state === 'uncertain') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Uncertain
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-red-700 dark:text-red-400">
      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      Rejected
    </span>
  );
}

export function DecisionLabel({ decision }: { decision: AssociationDecision | 'singleton' }) {
  switch (decision) {
    case 'matched':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Matched
        </span>
      );
    case 'ambiguous':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Ambiguous
        </span>
      );
    case 'needs_review':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Needs review
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-red-700 dark:text-red-400">
          <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Rejected
        </span>
      );
    case 'not_matched':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-600 dark:text-slate-400">
          Not matched
        </span>
      );
    case 'singleton':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-600 dark:text-slate-400">
          Singleton
        </span>
      );
  }
}

export function JobStateLabel({ state }: { state: JobState }) {
  const map: Record<JobState, { label: string; cls: string; icon: React.ReactNode }> = {
    queued: {
      label: 'Queued',
      cls: 'text-slate-600 dark:text-slate-400',
      icon: <Clock className="h-3.5 w-3.5" />,
    },
    running: {
      label: 'Running',
      cls: 'text-teal-700 dark:text-teal-400',
      icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />,
    },
    completed: {
      label: 'Completed',
      cls: 'text-emerald-700 dark:text-emerald-400',
      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    },
    failed: {
      label: 'Failed',
      cls: 'text-red-700 dark:text-red-400',
      icon: <XCircle className="h-3.5 w-3.5" />,
    },
    cancelled: {
      label: 'Cancelled',
      cls: 'text-slate-500 dark:text-slate-400',
      icon: <XCircle className="h-3.5 w-3.5" />,
    },
  };
  const item = map[state];
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium', item.cls)}>
      {item.icon}
      {item.label}
    </span>
  );
}

export function BackendUnavailableNotice({
  title = 'Compute engine offline',
  message,
  onConfigure,
  actionLabel = 'Configure backend',
}: {
  title?: string;
  message: string;
  onConfigure: () => void;
  actionLabel?: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-md border border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start gap-3">
        <ServerOff
          className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-400"
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{title}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {message}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onConfigure}
        className="shrink-0 self-start whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:self-center dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
      >
        {actionLabel}
      </button>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
      <Info className="h-5 w-5 text-slate-400" aria-hidden="true" />
      <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function InlineNotice({
  tone = 'neutral',
  title,
  children,
}: {
  tone?: 'neutral' | 'amber' | 'teal' | 'red';
  title?: string;
  children: React.ReactNode;
}) {
  const styles = {
    neutral:
      'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200',
    amber:
      'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200',
    teal:
      'border-teal-200 bg-teal-50/70 text-teal-900 dark:border-teal-800/70 dark:bg-teal-950/40 dark:text-teal-200',
    red:
      'border-red-200 bg-red-50/70 text-red-900 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-200',
  };
  return (
    <div className={cn('rounded-md border px-4 py-3 text-xs leading-relaxed', styles[tone])}>
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className={title ? 'mt-0.5' : ''}>{children}</div>
    </div>
  );
}

export function Button({
  variant = 'secondary',
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}) {
  const styles = {
    primary:
      'bg-[#0F766E] text-white hover:bg-[#115E59] border border-[#0F766E] dark:bg-teal-400 dark:text-[#031317] dark:border-teal-300/60 dark:hover:bg-teal-300 dark:shadow-[0_0_18px_-5px_rgba(45,212,191,0.55)] font-semibold disabled:opacity-50',
    secondary:
      'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 disabled:opacity-50 dark:bg-white/[0.04] dark:text-teal-50 dark:border-teal-300/20 dark:hover:bg-white/[0.09] dark:hover:border-teal-300/35',
    ghost:
      'bg-transparent text-slate-700 border border-transparent hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-teal-400/10 dark:hover:text-teal-100',
    danger:
      'bg-white text-red-700 border border-red-200 hover:bg-red-50 disabled:opacity-50 dark:bg-red-950/30 dark:text-red-300 dark:border-red-500/30 dark:hover:bg-red-950/55',
  };
  return (
    <button
      {...props}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed',
        styles[variant],
        className
      )}
    >
      {children}
    </button>
  );
}

export function formatNum(val: number | null | undefined, digits = 3): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return val.toFixed(digits);
}

export function formatPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${(val * 100).toFixed(digits)}%`;
}
