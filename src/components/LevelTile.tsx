// One level row on the Learn screen: a progress ring, the level's topic with a
// status line under it, a short ladder and a chevron.
//
// No level is ever locked: any level can be played at any time, in any order.
// The recommended next level is marked instead.

import { Link } from 'react-router-dom';
import type { Level } from '@/types';
import { useT } from '@/i18n/useT';
import { levelName } from '@/i18n/curriculumNames';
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

/** A small progress ring: the share of questions right, drawn as an arc. */
export function ProgressRing({ filled, green }: { readonly filled: number; readonly green: boolean }) {
  const R = 13.25;
  const C = 2 * Math.PI * R;
  return (
    <svg viewBox="0 0 30 30" aria-hidden="true" focusable="false" className="h-[30px] w-[30px] shrink-0 -rotate-90">
      <circle cx="15" cy="15" r={R} fill="none" strokeWidth="3.5" className="stroke-line" />
      {/* Nothing right yet: no arc at all (a round cap would draw a dot). */}
      {filled > 0 ? (
        <circle
          cx="15"
          cy="15"
          r={R}
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${(C * Math.min(1, filled)).toFixed(2)} ${C.toFixed(2)}`}
          data-testid="level-ring"
          className={green ? 'stroke-correct' : 'stroke-accent'}
        />
      ) : null}
    </svg>
  );
}

export function LevelTile({ level, counts, cleared, recommended }: LevelTileProps) {
  const { t } = useT();
  const total = level.questionIds.length;
  const right = counts.mastered + counts.familiar;
  const need = rightToClear(total);
  const solid = cleared && right >= need;

  const status = !cleared
    ? right < need
      ? // What is still missing, not the bar itself: "4 more to clear" with 5 of 9 right.
        t('worlds.level.toClear', { count: need - right })
      : // Enough right, but clearing also needs every question answered once.
        t('worlds.level.tryRest', { count: counts.new })
    : right >= need
      ? null
      : // Cleared by a past run, but fewer are right now: say so rather than
        // show "Cleared" over a mostly red bar.
        t('worlds.level.passed', { count: total - right });

  // "Cleared · 12 questions" when it is done; otherwise what is right, what is
  // still untried, and what clearing takes.
  const parts = solid
    ? [t('worlds.star.cleared'), t('worlds.levelCount', { count: total })]
    : [
        ...(right > 0 ? rightParts(t, counts, total) : []),
        // Left out when the status already asks for exactly those.
        ...(counts.new > 0 && !(right >= need && !cleared) ? [t('ladder.notTried', { count: counts.new })] : []),
        ...(right === 0 && counts.new === 0 ? rightParts(t, counts, total) : []),
        ...(status !== null ? [status] : []),
      ];

  return (
    <li>
      <Link to={`/level/${level.id}`} className="flex min-h-touch items-center gap-3 py-2.5">
        <ProgressRing filled={total === 0 ? 0 : right / total} green={solid} />

        <span className="min-w-0 flex-1">
          {/* The name wraps rather than truncates; the badge flows after it. */}
          <span className="block text-[15px] leading-snug text-fg">
            {levelName(t, level)}
            <span className="sr-only">, {t('worlds.levelCount', { count: total })}</span>
            {recommended && (
              <span className="ms-1.5 inline-block rounded-md bg-accent px-1.5 py-px align-[1px] text-[11px] font-semibold leading-4 text-accent-fg">
                {t('worlds.recommended')}
              </span>
            )}
          </span>
          <span className="block text-[13px] tabular-nums text-fg-muted" data-testid="level-right">
            {/* Each part stays whole, and carries the dot before it, so a line
                only breaks between parts and never ends on a dangling "·". */}
            {parts.map((part, i) => (
              <span key={part}>
                {i > 0 ? ' ' : null}
                <span className="whitespace-nowrap">{i > 0 ? `· ${part}` : part}</span>
              </span>
            ))}
          </span>
        </span>

        {/* Too short for a clearing tick: the status line says what clearing takes. */}
        <span className="w-12 shrink-0" data-testid="level-ladder">
          <LadderBar counts={counts} size="sm" />
        </span>
        <Chevron />
      </Link>
    </li>
  );
}
