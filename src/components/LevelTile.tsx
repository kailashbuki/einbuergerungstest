// One level row on the Learn screen, in the same list style as the practice
// sets: a badge, the level's topic, its ladder, one status line and a chevron.
//
// No level is ever locked: any level can be played at any time, in any order.
// The recommended next level is marked instead.

import { Link } from 'react-router-dom';
import type { Level } from '@/types';
import { useT } from '@/i18n/useT';
import { Chevron } from '@/components/practice';
import { LadderBar } from '@/components/charts/LadderBar';
import { CLEAR_THRESHOLD, type MasteryCounts } from '@/lib/mastery';

export interface LevelTileProps {
  readonly level: Level;
  /** The level's questions on the ladder. */
  readonly counts: MasteryCounts;
  /** From `isLevelCleared`, which can also count a past passing run. */
  readonly cleared: boolean;
  readonly recommended: boolean;
}

/**
 * "8 mastered · 4 right once": the two right steps of the ladder, by name, so
 * "right" never leaves open which of the two it means. Empty steps are left
 * out; with neither, "0 of 12 right".
 */
export function rightParts(
  t: (key: string, vars?: Record<string, string | number>) => string,
  counts: MasteryCounts,
  total: number,
): string[] {
  const parts = [
    counts.mastered > 0 ? t('ladder.mastered', { count: counts.mastered }) : null,
    counts.familiar > 0 ? t('ladder.right', { count: counts.familiar }) : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts : [t('worlds.level.right', { count: 0, total })];
}

export function rightBreakdown(
  t: (key: string, vars?: Record<string, string | number>) => string,
  counts: MasteryCounts,
  total: number,
): string {
  return rightParts(t, counts, total).join(' · ');
}

/** How many questions must be right (mastered or right once) to clear a level of `total`. */
export function rightToClear(total: number): number {
  // The epsilon keeps 0.7 × 10 at 7, not 7.000000000000001 → 8.
  return Math.ceil(CLEAR_THRESHOLD * total - 1e-9);
}

export function LevelTile({ level, counts, cleared, recommended }: LevelTileProps) {
  const { t } = useT();
  const total = level.questionIds.length;
  const right = counts.mastered + counts.familiar;
  const need = rightToClear(total);

  const status = !cleared
    ? right < need
      ? t('worlds.level.toClear', { count: need })
      : // Enough right, but clearing also needs every question answered once.
        t('worlds.level.tryRest', { count: counts.new })
      : right >= need
        ? t('worlds.star.cleared')
        : // Cleared by a past run, but fewer are right now: say so rather than
          // show "Cleared" over a mostly red bar.
          t('worlds.level.passed', { count: total - right });

  // The circle is a ring that fills as questions come right, around the count.
  const R = 15.5;
  const C = 2 * Math.PI * R;
  const filled = total === 0 ? 0 : Math.min(1, right / total);

  return (
    <li>
      <Link to={`/level/${level.id}`} className="flex min-h-touch items-center gap-3 py-2.5">
        <span aria-hidden="true" className="relative flex h-9 w-9 shrink-0 items-center justify-center">
          <svg viewBox="0 0 36 36" className="absolute inset-0 h-9 w-9 -rotate-90" focusable="false">
            <circle cx="18" cy="18" r={R} fill="none" strokeWidth="3" className="stroke-line" />
            {/* Nothing right yet: no arc at all (a round cap would draw a dot). */}
            {filled > 0 ? (
              <circle
                cx="18"
                cy="18"
                r={R}
                fill="none"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={`${(C * filled).toFixed(2)} ${C.toFixed(2)}`}
                data-testid="level-ring"
                className={cleared && right >= need ? 'stroke-correct' : 'stroke-accent'}
              />
            ) : null}
          </svg>
          <span className={`text-xs font-semibold tabular-nums ${recommended ? 'text-accent' : 'text-fg'}`}>{total}</span>
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-medium text-fg">{level.name}</span>
            {/* The circle shows the question count; this is its spoken form. */}
            <span className="sr-only">, {t('worlds.levelCount', { count: total })}</span>
            {recommended && (
              <span className="shrink-0 rounded-full bg-accent px-1.5 py-px text-[11px] font-semibold text-accent-fg">
                {t('worlds.recommended')}
              </span>
            )}
          </span>

          {/* The tick marks where the level clears; the line below says so in numbers. */}
          <span className="mt-1.5 block" data-testid="level-ladder">
            <LadderBar counts={counts} tick={CLEAR_THRESHOLD} size="sm" />
          </span>
          <span className="mt-1 block text-xs tabular-nums text-fg-muted" data-testid="level-right">
            {/* Each part stays whole; a line only breaks between parts. */}
            {rightParts(t, counts, total).map((part) => (
              <span key={part}>
                <span className="whitespace-nowrap">{part}</span>
                {' · '}
              </span>
            ))}
            <span className="whitespace-nowrap">{status}</span>
          </span>
        </span>

        <Chevron />
      </Link>
    </li>
  );
}
