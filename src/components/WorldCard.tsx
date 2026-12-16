// Worlds on the Learn screen, as grouped lists:
//
//   - `WorldSection`: the open world. A small caps header ("POLITIK IN DER
//     DEMOKRATIE · 96") over a white list of its levels, then a drill over the
//     whole world and one over its untried questions.
//   - `WorldRow`: every other world as one row (name, size, levels cleared, a
//     short ladder). Tapping it makes it the open world.
//
// Nothing is locked: every level can be played at any time.

import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { Chevron } from '@/components/practice';
import type { SessionResult, World } from '@/types';
import type { ProgressMap } from '@/lib/progressModel';
import { isLevelCleared, masteryCountsOf, type MasteryCounts } from '@/lib/mastery';
import { LadderBar } from '@/components/charts/LadderBar';
import { lastAnswersForLevel } from '@/lib/nextStep';
import { useT } from '@/i18n/useT';
import { LevelTile } from './LevelTile';

export interface WorldSummary {
  /** Each question once, in case a question ever sits in two levels. */
  readonly questionCount: number;
  readonly counts: MasteryCounts;
  /** Per level, in order. */
  readonly cleared: readonly boolean[];
  readonly clearedCount: number;
}

export function summarizeWorld(world: World, progress: ProgressMap, sessions: readonly SessionResult[]): WorldSummary {
  const ids = [...new Set(world.levels.flatMap((level) => level.questionIds))];
  const cleared = world.levels.map((level) =>
    isLevelCleared(level.questionIds, progress, lastAnswersForLevel(sessions, level.id)),
  );
  return {
    questionCount: ids.length,
    counts: masteryCountsOf(ids, progress),
    cleared,
    clearedCount: cleared.filter(Boolean).length,
  };
}

export interface WorldSectionProps {
  readonly world: World;
  readonly summary: WorldSummary;
  readonly progress: ProgressMap;
  /** The single level the map recommends playing next, or `null` if none. */
  readonly recommendedLevelId: string | null;
  /** Runs a drill over this world's own questions. */
  readonly practiceHref: string;
  /** Runs a drill over this world's questions never answered yet. */
  readonly practiceNewHref: string;
}

/** The open world: its levels as a grouped list. The heading takes focus when another world is opened. */
export const WorldSection = forwardRef<HTMLHeadingElement, WorldSectionProps>(function WorldSection(
  { world, summary, progress, recommendedLevelId, practiceHref, practiceNewHref },
  headingRef,
) {
  const { t, formatNumber } = useT();
  const headingId = `world-${world.id}`;
  return (
    <section aria-labelledby={headingId} data-testid="open-world" data-world={world.id}>
      <h2
        ref={headingRef}
        id={headingId}
        tabIndex={-1}
        className="scroll-mt-24 px-4 pb-1.5 text-[13px] uppercase tracking-wide text-fg-muted outline-none"
      >
        <span>{world.name}</span>
        {' · '}
        <span className="tabular-nums" data-testid="world-total">
          {formatNumber(summary.questionCount)}
        </span>
        <span className="sr-only">
          {' '}
          {t('worlds.levelCount', { count: summary.questionCount })},{' '}
          {t('worlds.subtitle', { cleared: summary.clearedCount, total: world.levels.length, count: world.levels.length })}
        </span>
      </h2>
      <ul className="divide-y divide-line rounded-xl bg-surface-raised ps-4 pe-3">
        {world.levels.map((level, index) => (
          <LevelTile
            key={level.id}
            level={level}
            counts={masteryCountsOf(level.questionIds, progress)}
            cleared={summary.cleared[index]!}
            recommended={level.id === recommendedLevelId}
          />
        ))}
        <li>
          <Link
            to={practiceHref}
            data-testid="practise-world"
            className="flex min-h-touch items-center justify-between gap-3 py-2.5 text-[15px] text-accent"
          >
            {t('learn.practiseWorld')}
            <Chevron />
          </Link>
        </li>
        {/* Only while there is something new left in this world. */}
        {summary.counts.new > 0 && (
          <li>
            <Link
              to={practiceNewHref}
              data-testid="practise-world-new"
              className="flex min-h-touch items-center justify-between gap-3 py-2.5 text-[15px] text-accent"
            >
              {t('learn.practiseWorldNew')}
              <span className="flex items-center gap-1">
                <span className="tabular-nums text-fg-muted">{formatNumber(summary.counts.new)}</span>
                <Chevron />
              </span>
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
});

export interface WorldRowProps {
  readonly world: World;
  readonly summary: WorldSummary;
  readonly onOpen: () => void;
}

/** A folded world: one row; tapping it opens the world in place of the current one. */
export function WorldRow({ world, summary, onOpen }: WorldRowProps) {
  const { t } = useT();
  const all = summary.clearedCount === world.levels.length;
  return (
    <li data-testid="world-row" data-world={world.id}>
      <button
        type="button"
        onClick={onOpen}
        aria-expanded={false}
        className="flex min-h-touch w-full items-center gap-3 py-2.5 text-start"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-fg">{world.name}</span>
          <span className="block text-[13px] tabular-nums text-fg-muted" data-testid="world-total">
            {t('worlds.levelCount', { count: summary.questionCount })}
            {' · '}
            {all
              ? t('worlds.star.cleared')
              : t('worlds.subtitle', { cleared: summary.clearedCount, total: world.levels.length, count: world.levels.length })}
          </span>
        </span>
        <span className="w-16 shrink-0" data-testid="world-ladder">
          <LadderBar counts={summary.counts} size="sm" />
        </span>
        <Chevron />
      </button>
    </li>
  );
}
