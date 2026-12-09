// One level row on the Learn screen, in the same list style as the practice
// sets: a badge, the level's topic, its ladder, one status line and a chevron.
//
// Always a real `<Link>`, even when soft-locked: `isLevelUnlocked` gates are a
// nudge, never a wall (see `src/lib/curriculum.ts`), so a locked row stays
// focusable and navigable and says which level opens it instead of being inert.

import { Link } from 'react-router-dom';
import type { Level } from '@/types';
import type { LevelGate } from '@/lib/curriculum';
import { useT } from '@/i18n/useT';
import { Chevron } from '@/components/practice';
import { LadderBar } from '@/components/charts/LadderBar';
import { CLEAR_THRESHOLD, type MasteryCounts } from '@/lib/mastery';

export interface LevelTileProps {
  readonly level: Level;
  readonly gate: LevelGate;
  /** The level's questions on the ladder. */
  readonly counts: MasteryCounts;
  /** From `isLevelCleared`, which can also count a past passing run. */
  readonly cleared: boolean;
  readonly recommended: boolean;
  /** Label of the level that opens this one, when it is soft-locked. */
  readonly previousLabel: string | null;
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

function LockIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={12}
      height={12}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="inline-block flex-none align-[-1px]"
    >
      <rect x="5" y="11" width="14" height="9" rx="1.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function LevelTile({ level, gate, counts, cleared, recommended, previousLabel }: LevelTileProps) {
  const { t } = useT();
  const locked = !gate.unlocked;
  const total = level.questionIds.length;
  const right = counts.mastered + counts.familiar;
  const need = rightToClear(total);

  const status = locked
    ? t('worlds.level.locked', { level: previousLabel ?? '' })
    : !cleared
      ? t('worlds.level.toClear', { count: need })
      : right >= need
        ? t('worlds.star.cleared')
        : // Cleared by a past run, but fewer are right now: say so rather than
          // show "Cleared" over a mostly red bar. `isLevelCleared` itself is
          // unchanged, since unlocking depends on it.
          t('worlds.level.passed', { count: total - right });

  const badge = recommended
    ? 'bg-accent text-accent-fg'
    : locked
      ? 'bg-surface text-fg-muted'
      : 'bg-accent/10 text-accent';

  return (
    <li>
      <Link to={`/level/${level.id}`} className="flex min-h-touch items-center gap-3 py-2.5">
        <span
          aria-hidden="true"
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${badge}`}
        >
          {level.label}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="sr-only">{t('level.title', { name: level.label })}: </span>
            <span className={`truncate text-sm font-medium ${locked ? 'text-fg-muted' : 'text-fg'}`}>{level.name}</span>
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
            <span className="whitespace-nowrap">
              {locked && (
                <>
                  <LockIcon />{' '}
                </>
              )}
              {status}
            </span>
          </span>
        </span>

        <Chevron />
      </Link>
    </li>
  );
}
