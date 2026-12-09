// One world's card on the Learn screen, in the same style as the practice sets:
// header (name, levels cleared), the world's question ladder, its levels as a
// divided list, and a last row that drills the whole world.
//
// A world is never locked as a whole by curriculum design — `isLevelUnlocked`
// always opens the first level of every world (`reason: 'first-in-world'`) —
// so all gating lives on the individual `LevelTile`s, not here.

import { useState, type SyntheticEvent } from "react";
import { Link } from "react-router-dom";
import { Chevron } from "@/components/practice";
import type { SessionResult, World } from "@/types";
import type { ProgressMap } from "@/lib/progressModel";
import { isLevelUnlocked } from "@/lib/curriculum";
import {
  isLevelCleared,
  levelProgressPercent,
  masteryCountsOf,
} from "@/lib/mastery";
import { LadderBar, LadderFigures } from "@/components/charts/LadderBar";
import { lastAnswersForLevel } from "@/lib/nextStep";
import { useT } from "@/i18n/useT";
import { LevelTile } from "./LevelTile";

export interface WorldCardProps {
  readonly world: World;
  readonly progress: ProgressMap;
  readonly sessions: readonly SessionResult[];
  /** The single level the map recommends playing next, or `null` if none. */
  readonly recommendedLevelId: string | null;
  /** Runs a drill over this world's own questions. */
  readonly practiceHref: string;
}

export function WorldCard({
  world,
  progress,
  sessions,
  recommendedLevelId,
  practiceHref,
}: WorldCardProps) {
  const { t } = useT();
  const [open, setOpen] = useState(
    // Open only the world holding the next level, so it is not many screens
    // down; every other world still shows its ladder while folded.
    () => world.levels.some((level) => level.id === recommendedLevelId),
  );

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
    percentByLevel[level.id] = levelProgressPercent(
      level.questionIds,
      progress,
    );
  }

  const cleared = world.levels.map((level) =>
    isLevelCleared(
      level.questionIds,
      progress,
      lastAnswersForLevel(sessions, level.id),
    ),
  );
  const clearedCount = cleared.filter(Boolean).length;
  // Gating looks only at the previous level in the same world, so this world's
  // own cleared levels are all `isLevelUnlocked` needs.
  const clearedIds = new Set(world.levels.filter((_, i) => cleared[i]).map((level) => level.id));

  return (
    <details
      open={open}
      onToggle={handleToggle}
      className={[
        "group rounded-2xl border px-4 pb-1 pt-3",
        world.heimat
          ? "border-accent bg-accent/5"
          : "border-line bg-surface-raised",
      ].join(" ")}
    >
      {/* The summary carries the world's ladder, so a collapsed world still
          shows where it stands, not just its name. */}
      <summary className="block cursor-pointer list-none pb-2.5 [&::-webkit-details-marker]:hidden">
        <span className="flex min-h-touch items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-fg">
                {world.name}
              </h2>
              {world.heimat && (
                <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-fg">
                  {t("worlds.alwaysOpen")}
                </span>
              )}
            </span>
          </span>
          <span className="flex flex-none items-center gap-1 text-xs tabular-nums text-fg-muted">
            {t("worlds.subtitle", {
              cleared: clearedCount,
              total: world.levels.length,
            })}
            <span className="transition-transform group-open:rotate-90 rtl:group-open:-rotate-90">
              <Chevron />
            </span>
          </span>
        </span>
        {/* The same ladder as the dashboard, with counts, never a percent. */}
        <span className="mt-1 block" data-testid="world-ladder">
          <LadderBar counts={counts} />
          <span className="mt-1.5 block">
            <LadderFigures counts={counts} />
          </span>
        </span>
      </summary>

      <ul className="divide-y divide-line border-t border-line">
        {world.levels.map((level, index) => {
          const gate = isLevelUnlocked(level.id, percentByLevel, clearedIds);
          const previous = world.levels.find(
            (l) => l.id === gate.previousLevelId,
          );
          return (
            <LevelTile
              key={level.id}
              level={level}
              gate={gate}
              counts={masteryCountsOf(level.questionIds, progress)}
              cleared={cleared[index]!}
              recommended={level.id === recommendedLevelId}
              previousLabel={previous?.label ?? null}
            />
          );
        })}
        <li>
          <Link
            to={practiceHref}
            data-testid="practise-world"
            className="flex min-h-touch items-center justify-between gap-3 py-2.5 text-sm font-medium text-accent"
          >
            {t("learn.practiseWorld")}
            <Chevron />
          </Link>
        </li>
      </ul>
    </details>
  );
}
