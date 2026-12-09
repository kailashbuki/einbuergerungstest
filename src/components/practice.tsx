// Practice building blocks for the Learn screen: the "due for review" card, the
// question-per-drill size picker and the practice-set rows. They used to make up
// the Drill tab; Learn now composes them around the world path, so there is one
// place to study from instead of two tabs that each had their own "start here".
//
// Every link goes straight to the runner at `/drill/run`, which reads its whole
// configuration from the URL:
//
//   /drill/run?scope=due|new|missed|nemesis|flagged|all&size=<n>
//   /drill/run?scope=world&world=<world id>&size=<n>
//
// The size choice is per visit (component state), never a stored setting:
// persisting it would add a field to the saved document.

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { DEFAULT_DRILL_SIZE } from '@/lib/scheduler';

/** 33 is the real exam's length. */
export const DRILL_SIZES = [DEFAULT_DRILL_SIZE, 20, 33] as const;

export function drillHref(scope: string, size: number, extra: Readonly<Record<string, string>> = {}): string {
  const params = new URLSearchParams({ scope, ...extra });
  params.set('size', String(size));
  return `/drill/run?${params.toString()}`;
}

export function Chevron() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4 shrink-0 text-fg-muted rtl:-scale-x-100"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path d="m8 5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SetIcon({ path, muted }: { readonly path: string; readonly muted: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${muted ? 'bg-surface text-fg-muted' : 'bg-accent/10 text-accent'}`}
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}

export const SET_ICONS = {
  missed: 'M6 6l8 8M14 6l-8 8',
  nemesis: 'M10 6v5M10 14h.01M3 10a7 7 0 1 0 14 0 7 7 0 0 0-14 0',
  flagged: 'm10 3 2.2 4.5 4.8.7-3.5 3.4.8 4.9L10 14.2l-4.3 2.3.8-4.9L3 8.2l4.8-.7z',
  all: 'M4 7h12M4 13h12',
} as const;

export interface SetRowProps {
  readonly testId: string;
  readonly to: string;
  readonly title: string;
  readonly detail: string;
  readonly count: number;
  readonly icon: string;
}

/** One drillable set. With nothing in it, it stays visible but is not a link. */
export function SetRow({ testId, to, title, detail, count, icon }: SetRowProps) {
  const { formatNumber } = useT();
  const empty = count === 0;
  const body: ReactNode = (
    <>
      <SetIcon path={icon} muted={empty} />
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-medium ${empty ? 'text-fg-muted' : 'text-fg'}`}>{title}</span>
        <span className="block text-xs text-fg-muted">{detail}</span>
      </span>
      <span className={`shrink-0 text-sm font-semibold tabular-nums ${empty ? 'text-fg-muted' : 'text-fg'}`}>
        {formatNumber(count)}
      </span>
      {empty ? <span aria-hidden="true" className="w-4 shrink-0" /> : <Chevron />}
    </>
  );
  return (
    <li data-testid={testId}>
      {empty ? (
        <div className="flex min-h-touch items-center gap-3 py-2.5">{body}</div>
      ) : (
        <Link to={to} className="flex min-h-touch items-center gap-3 py-2.5">
          {body}
        </Link>
      )}
    </li>
  );
}

/** 10 / 20 / 33, applied to every practice link on the screen. */
export function SizePicker({ size, onChange }: { readonly size: number; readonly onChange: (size: number) => void }) {
  const { t, formatNumber } = useT();
  return (
    <div className="flex items-center justify-between gap-3">
      <p id="drill-size" className="text-sm text-fg-muted">
        {t('drill.size.label')}
      </p>
      <div role="radiogroup" aria-labelledby="drill-size" className="flex rounded-xl border border-line bg-surface-raised p-0.5">
        {DRILL_SIZES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={size === s}
            onClick={() => onChange(s)}
            className={`min-h-touch min-w-touch rounded-lg px-3 text-sm font-medium tabular-nums ${size === s ? 'bg-accent text-accent-fg' : 'text-fg-muted'}`}
          >
            {formatNumber(s)}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The review card: shown only when something is due, because then it is the
 * most useful thing to do (the same order as the dashboard's next action).
 * It starts one drill's worth, and says exactly how many that is.
 */
export function ReviewCard({ due, size }: { readonly due: number; readonly size: number }) {
  const { t, formatNumber } = useT();
  if (due === 0) return null;
  return (
    <section aria-labelledby="learn-due" data-testid="review-card" className="rounded-2xl border border-accent bg-accent/5 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="learn-due" className="text-base font-semibold text-fg">
            {t('drill.scope.due')}
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">{t('drill.due.desc')}</p>
        </div>
        <p className="shrink-0 text-2xl font-semibold leading-none tabular-nums text-fg">{formatNumber(due)}</p>
      </div>
      <Link
        to={drillHref('due', size)}
        className="mt-3 flex min-h-touch items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-fg"
      >
        {t('drill.due.start', { count: formatNumber(Math.min(due, size)) })}
      </Link>
    </section>
  );
}
