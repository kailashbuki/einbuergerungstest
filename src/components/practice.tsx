// Practice building blocks for the Learn screen: the question-per-drill size
// picker and the practice-set rows. They used to make up
// the Drill tab; Learn now composes them around the world path, so there is one
// place to study from instead of two tabs that each had their own "start here".
//
// Every link goes straight to the runner at `/drill/run`, which reads its whole
// configuration from the URL:
//
//   /drill/run?scope=due|new|missed|nemesis|flagged|all&size=<n>
//   /drill/run?scope=world&world=<world id>&size=<n>
//
// The size choice is a device-local UI preference in localStorage
// (`ebt.drillSize`), never a field of the saved (and synced) settings document.

import { useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { DEFAULT_DRILL_SIZE } from '@/lib/scheduler';

/** 33 is the real exam's length. */
export const DRILL_SIZES = [DEFAULT_DRILL_SIZE, 20, 33] as const;

/** localStorage key of the remembered questions-per-drill choice. */
export const DRILL_SIZE_KEY = 'ebt.drillSize';

function storedDrillSize(): number {
  try {
    const n = Number(localStorage.getItem(DRILL_SIZE_KEY));
    return (DRILL_SIZES as readonly number[]).includes(n) ? n : DEFAULT_DRILL_SIZE;
  } catch {
    // Storage blocked (private mode, a sandboxed frame): the default it is.
    return DEFAULT_DRILL_SIZE;
  }
}

/** The questions-per-drill choice, remembered on this device across visits. */
export function useDrillSize(): readonly [number, (size: number) => void] {
  const [size, setSize] = useState<number>(storedDrillSize);
  const choose = useCallback((next: number) => {
    setSize(next);
    try {
      localStorage.setItem(DRILL_SIZE_KEY, String(next));
    } catch {
      // Not remembered, but still applied for this visit.
    }
  }, []);
  return [size, choose] as const;
}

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
      <svg
        viewBox="0 0 20 20"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={path} />
      </svg>
    </span>
  );
}

export const SET_ICONS = {
  missed: 'M6 6l8 8M14 6l-8 8',
  nemesis: 'M10 6v5M10 14h.01M3 10a7 7 0 1 0 14 0 7 7 0 0 0-14 0',
  flagged: 'M5 17V3.5M5 3.5h9l-1.6 3.25L14 10H5',
  new: 'M10 3v2M10 15v2M3 10h2M15 10h2M5 5l1.4 1.4M13.6 13.6 15 15M5 15l1.4-1.4M13.6 6.4 15 5',
  // Two arrows chasing round: go through the lot.
  all: 'M16 10a6 6 0 0 1-10.4 4.1M4 10a6 6 0 0 1 10.4-4.1M14.5 3v3h-3M5.5 17v-3h3',
} as const;

export interface SetRowProps {
  /** A link target: `/worlds#missed` scrolls to the row with this id. */
  readonly id?: string;
  readonly testId: string;
  readonly to: string;
  readonly title: string;
  readonly detail: string;
  readonly count: number;
  readonly icon: string;
}

/** One drillable set. With nothing in it, it stays visible but is not a link. */
export function SetRow({ testId, id, to, title, detail, count, icon }: SetRowProps) {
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
    <li data-testid={testId} id={id}>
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

/**
 * "Questions per session  10│20│33": one row of a grouped list, the label at the
 * start and a compact segmented control at the end. A radio group with one Tab
 * stop; the arrow keys move the choice (mirrored under RTL), Home and End jump.
 * Each segment is 44px wide with a 44px tall hit area.
 */
export function SizeRow({ size, onChange }: { readonly size: number; readonly onChange: (size: number) => void }) {
  const { t, formatNumber } = useT();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const labelId = 'drill-size-label';
  const at = Math.max(0, (DRILL_SIZES as readonly number[]).indexOf(size));

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const rtl =
      getComputedStyle(event.currentTarget).direction === 'rtl' ||
      event.currentTarget.closest('[dir]')?.getAttribute('dir') === 'rtl';
    const n = DRILL_SIZES.length;
    const step = (
      {
        ArrowRight: rtl ? -1 : 1,
        ArrowLeft: rtl ? 1 : -1,
        ArrowDown: 1,
        ArrowUp: -1,
      } as Record<string, number | undefined>
    )[event.key];
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? n - 1 : step === undefined ? null : (at + step + n) % n;
    if (next === null) return;
    event.preventDefault();
    onChange(DRILL_SIZES[next]!);
    refs.current[next]?.focus();
  };

  return (
    <li data-testid="size-row" className="flex min-h-touch items-center justify-between gap-3 py-1.5">
      <span id={labelId} className="min-w-0 text-[15px] text-fg">
        {t('drill.size.label')}
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="flex shrink-0 gap-0.5 rounded-lg bg-line/70 p-0.5">
        {DRILL_SIZES.map((s, i) => (
          <button
            key={s}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={size === s}
            tabIndex={i === at ? 0 : -1}
            onClick={() => onChange(s)}
            onKeyDown={onKeyDown}
            className={[
              "relative h-8 w-11 rounded-md text-[13px] tabular-nums transition-colors after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
              size === s ? 'bg-surface-raised font-semibold text-fg shadow-sm' : 'font-medium text-fg',
            ].join(' ')}
          >
            {formatNumber(s)}
          </button>
        ))}
      </div>
    </li>
  );
}
