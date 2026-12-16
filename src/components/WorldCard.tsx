// Worlds on the Learn screen: one Topics list, a row per world (name, size,
// levels cleared, a short ladder). A row opens its levels in place, followed by
// a drill over the whole world and one over its untried questions.
//
// Nothing is locked: every level can be played at any time.

import { Link } from 'react-router-dom';
import { Chevron } from '@/components/practice';
import type { SessionResult, World } from '@/types';
import type { ProgressMap } from '@/lib/progressModel';
import { isLevelCleared, masteryCountsOf, type MasteryCounts } from '@/lib/mastery';
import { LadderBar } from '@/components/charts/LadderBar';
import { bestAnswersForLevel } from '@/lib/nextStep';
import { useT } from '@/i18n/useT';
import { worldName } from '@/i18n/curriculumNames';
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
    isLevelCleared(level.questionIds, progress, bestAnswersForLevel(sessions, level)),
  );
  return {
    questionCount: ids.length,
    counts: masteryCountsOf(ids, progress),
    cleared,
    clearedCount: cleared.filter(Boolean).length,
  };
}

export interface WorldItemProps {
  readonly world: World;
  readonly summary: WorldSummary;
  readonly progress: ProgressMap;
  /** The single level the map recommends playing next, or `null` if none. */
  readonly recommendedLevelId: string | null;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  /** Runs a drill over this world's own questions. */
  readonly practiceHref: string;
  /** Runs a drill over this world's questions never answered yet. */
  readonly practiceNewHref: string;
}

/**
 * One world in the Topics list. The row stays where it is; tapping it opens its
 * levels underneath, in place, and tapping again closes them.
 */
export function WorldItem({
  world,
  summary,
  progress,
  recommendedLevelId,
  expanded,
  onToggle,
  practiceHref,
  practiceNewHref,
}: WorldItemProps) {
  const { t, formatNumber } = useT();
  const all = summary.clearedCount === world.levels.length;
  const panelId = `world-${world.id}-levels`;
  return (
    <li data-testid="world-row" data-world={world.id} data-expanded={expanded ? 'true' : undefined}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="flex min-h-touch w-full items-center gap-3 py-2.5 text-start"
      >
        <span className="min-w-0 flex-1">
          <span className={`block text-[15px] text-fg ${expanded ? 'font-semibold' : ''}`}>{worldName(t, world)}</span>
          {/* Each part stays whole and carries its dot, as on a level row: a line
              only breaks between parts, never after a dangling "·". */}
          <span className="block text-[13px] tabular-nums text-fg-muted" data-testid="world-total">
            <span className="whitespace-nowrap">{t('worlds.levelCount', { count: summary.questionCount })}</span>{' '}
            <span className="whitespace-nowrap">
              {'· '}
              {all
                ? t('worlds.star.cleared')
                : t('worlds.subtitle', {
                    cleared: summary.clearedCount,
                    total: world.levels.length,
                    count: world.levels.length,
                  })}
            </span>
          </span>
        </span>
        <span className="w-12 shrink-0" data-testid="world-ladder">
          <LadderBar counts={summary.counts} size="sm" />
        </span>
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          focusable="false"
          className={`h-4 w-4 shrink-0 text-fg-muted transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 7.5l5 5 5-5" />
        </svg>
      </button>

      {expanded ? (
        <ul
          id={panelId}
          data-testid="open-world"
          data-world={world.id}
          className="-me-1 mb-1 divide-y divide-line border-t border-line ps-2"
        >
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
      ) : null}
    </li>
  );
}
