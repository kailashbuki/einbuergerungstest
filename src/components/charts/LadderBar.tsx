// The question ladder, drawn the same way on every screen.
//
// Every question sits on one step: Not tried → Missed → Right once → Mastered
// (`masteryOf` in `src/lib/mastery.ts`: new / learning / familiar / mastered).
// One bar shows the split, filled from the inline-start edge strongest first;
// the empty track is "not tried". Next to it go COUNTS, one per segment, never
// a percentage: a percentage beside a stacked bar has no segment it matches.
//
// Colour is never the only channel. The two green steps differ in lightness,
// "missed" is red AND hatched, and every count is written out in words. The bar
// is plain HTML with logical sizes, so it mirrors under `dir="rtl"` on its own.

import { useT } from '@/i18n/useT';
import type { MasteryCounts } from '@/lib/mastery';

/** Fill classes per step, shared by bar segments and legend swatches. */
export const LADDER_FILL = {
  mastered: 'bg-ladder-mastered',
  familiar: 'bg-ladder-right',
  learning: 'ladder-missed',
  new: 'bg-ladder-track shadow-[inset_0_0_0_1px_rgb(var(--color-fg-muted)/0.35)]',
} as const;

/** Drawn order, strongest first. `new` is the empty track, not a segment. */
const SEGMENTS = ['mastered', 'familiar', 'learning'] as const;

export type LadderStep = keyof typeof LADDER_FILL;

export function ladderTotal(counts: MasteryCounts): number {
  return counts.new + counts.learning + counts.familiar + counts.mastered;
}

export interface LadderBarProps {
  readonly counts: MasteryCounts;
  /**
   * Optional marker, 0–1 of the bar, e.g. where a level clears. Drawn as a tick
   * across the bar; its meaning must be stated in text next to it.
   */
  readonly tick?: number | undefined;
  readonly size?: 'md' | 'sm';
  readonly testId?: string;
}

export function LadderBar({ counts, tick, size = 'md', testId }: LadderBarProps) {
  const total = ladderTotal(counts);
  return (
    <span
      aria-hidden="true"
      data-testid={testId}
      className={`relative flex w-full gap-0.5 rounded-full bg-ladder-track ${size === 'md' ? 'h-2.5' : 'h-2'}`}
    >
      <span className="flex h-full w-full gap-0.5 overflow-hidden rounded-full">
        {SEGMENTS.map((step) =>
          total > 0 && counts[step] > 0 ? (
            <span
              key={step}
              data-step={step}
              className={`h-full shrink-0 ${LADDER_FILL[step]}`}
              style={{ inlineSize: `${(counts[step] / total) * 100}%` }}
            />
          ) : null,
        )}
      </span>
      {tick !== undefined ? (
        <span
          data-testid="ladder-tick"
          className="absolute -inset-y-1 w-0.5 rounded-full bg-fg"
          style={{ insetInlineStart: `${Math.min(1, Math.max(0, tick)) * 100}%` }}
        />
      ) : null}
    </span>
  );
}

/** Stand-in for the number, so a translation can put it anywhere in the sentence. */
const MARK = '\u0000';

const FIGURE_KEYS: Readonly<Record<LadderStep, string>> = {
  mastered: 'ladder.mastered',
  familiar: 'ladder.right',
  learning: 'ladder.missed',
  new: 'ladder.notTried',
};

const FIGURE_ORDER: readonly LadderStep[] = ['mastered', 'familiar', 'learning', 'new'];

/**
 * "12 mastered · 7 right once · 1 missed · 4 not tried", each with the swatch
 * of its segment and the number in bold. The number is spliced into the
 * translated template, so locales that put it last keep their own word order.
 */
export function LadderFigures({ counts }: { readonly counts: MasteryCounts }) {
  const { t, formatNumber } = useT();
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-fg-muted" data-testid="ladder-figures">
      {FIGURE_ORDER.map((step) => {
        const [before = '', after = ''] = t(FIGURE_KEYS[step], { count: MARK }).split(MARK);
        return (
          <span key={step} data-figure={step} className="inline-flex items-center gap-1">
            <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${LADDER_FILL[step]}`} />
            <span>
              {before}
              <strong className="font-semibold tabular-nums text-fg">{formatNumber(counts[step])}</strong>
              {after}
            </span>
          </span>
        );
      })}
    </span>
  );
}
