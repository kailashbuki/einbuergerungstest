// One world's card on the world map: header (name, star total), the world's
// question ladder, and its levels.
//
// A world is never locked as a whole by curriculum design — `isLevelUnlocked`
// always opens the first level of every world (`reason: 'first-in-world'`) —
// so all gating lives on the individual `LevelTile`s, not here.

import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { Chevron } from '@/components/practice';
import type { AnswerRecord, SessionResult, World } from '@/types';
import type { ProgressMap } from '@/lib/progressModel';
import { isLevelUnlocked } from '@/lib/curriculum';
import { isLevelCleared, levelProgressPercent, levelStars, masteryCountsOf } from '@/lib/mastery';
import { LadderBar, LadderFigures } from '@/components/charts/LadderBar';
import { lastAnswersForLevel } from '@/lib/nextStep';
import { useT } from '@/i18n/useT';
import { LevelTile, type LevelCta } from './LevelTile';

export interface WorldCardProps {
  readonly world: World;
  readonly progress: ProgressMap;
  readonly sessions: readonly SessionResult[];
  /** The single level the map recommends playing next, or `null` if none. */
  readonly recommendedLevelId: string | null;
  /** Runs a drill over this world's own questions. */
  readonly practiceHref: string;
}

function levelCta(
  questionIds: readonly string[],
  progress: ProgressMap,
  passAnswers: readonly AnswerRecord[] | undefined,
): LevelCta {
  const started = questionIds.some((id) => (progress[id]?.seen ?? 0) > 0);
  if (!started) return 'level.start';
  return isLevelCleared(questionIds, progress, passAnswers) ? 'level.replay' : 'level.continue';
}

export function WorldCard({ world, progress, sessions, recommendedLevelId, practiceHref }: WorldCardProps) {
  const { t } = useT();
  const [open, setOpen] = useState(true);

  const handleToggle = (event: SyntheticEvent<HTMLDetailsElement>): void => {
    setOpen(event.currentTarget.open);
  };

  const allQuestionIds = world.levels.flatMap((level) => level.questionIds);
  const counts = masteryCountsOf(allQuestionIds, progress);

  // Gating only ever looks at the previous level within the *same* world (see
  // `FEDERAL_LEVEL_POSITIONS` in curriculum.ts), so a percent map scoped to
  // this world's own levels is all `isLevelUnlocked` ever needs.
  const percentByLevel: Record<string, number> = {};
  for (const level of world.levels) {
    percentByLevel[level.id] = levelProgressPercent(level.questionIds, progress);
  }

  let starsEarned = 0;
  for (const level of world.levels) {
    starsEarned += levelStars(level.questionIds, progress, lastAnswersForLevel(sessions, level.id));
  }
  const starsTotal = world.levels.length * 3;

  return (
    <details
      open={open}
      onToggle={handleToggle}
      className={[
        'rounded-2xl border p-3',
        world.heimat ? 'border-accent bg-accent/5' : 'border-line bg-surface-raised',
      ].join(' ')}
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-base font-semibold text-fg">{world.name}</span>
            {world.heimat && (
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-fg">
                {t('worlds.alwaysOpen')}
              </span>
            )}
          </span>
        </span>
        {/* No dedicated i18n key exists for "N of M stars" at world scope
            (`worlds.stars` is fixed to a denominator of 3, per-level); reusing
            the generic `common.of` here rather than inventing a key. */}
        <span className="flex-none text-xs font-medium text-fg-muted">
          {t('common.of', { current: starsEarned, total: starsTotal })}
        </span>
      </summary>

      {/* The same ladder as Drill and the dashboard, with counts, never a percent. */}
      <div className="mt-1" data-testid="world-ladder">
        <LadderBar counts={counts} />
        <div className="mt-1.5">
          <LadderFigures counts={counts} />
        </div>
      </div>

      <ul className="mt-3 space-y-2">
        {world.levels.map((level) => {
          const gate = isLevelUnlocked(level.id, percentByLevel);
          const passAnswers = lastAnswersForLevel(sessions, level.id);
          const stars = levelStars(level.questionIds, progress, passAnswers);
          const cta = levelCta(level.questionIds, progress, passAnswers);
          const levelCounts = masteryCountsOf(level.questionIds, progress);
          return (
            <LevelTile
              key={level.id}
              level={level}
              gate={gate}
              stars={stars}
              cta={cta}
              counts={levelCounts}
              cleared={isLevelCleared(level.questionIds, progress, passAnswers)}
              recommended={level.id === recommendedLevelId}
            />
          );
        })}
      </ul>

      <Link
        to={practiceHref}
        data-testid="practise-world"
        className="mt-2 flex min-h-touch items-center justify-end gap-1 text-sm font-medium text-accent"
      >
        {t('learn.practiseWorld')}
        <Chevron />
      </Link>
    </details>
  );
}
