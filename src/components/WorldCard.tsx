// One world's card on the Learn screen, in the same style as the practice sets:
// header (name, levels cleared), the world's question ladder, its levels as a
// divided list, and a last row that drills the whole world.
// Nothing is locked: every level can be played at any time.

import { useState, type SyntheticEvent } from "react";
import { Link } from "react-router-dom";
import { Chevron } from "@/components/practice";
import type { SessionResult, World } from "@/types";
import type { ProgressMap } from "@/lib/progressModel";
import {
  isLevelCleared,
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
  /** Runs a drill over this world's questions never answered yet. */
  readonly practiceNewHref: string;
}

export function WorldCard({
  world,
  progress,
  sessions,
  recommendedLevelId,
  practiceHref,
  practiceNewHref,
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

  // Each question once: a final test reuses questions from the levels before it.
  const allQuestionIds = [...new Set(world.levels.flatMap((level) => level.questionIds))];
  const counts = masteryCountsOf(allQuestionIds, progress);

  const cleared = world.levels.map((level) =>
    isLevelCleared(
      level.questionIds,
      progress,
      lastAnswersForLevel(sessions, level.id),
    ),
  );
  const clearedCount = cleared.filter(Boolean).length;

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
          return (
            <LevelTile
              key={level.id}
              level={level}
              counts={masteryCountsOf(level.questionIds, progress)}
              cleared={cleared[index]!}
              recommended={level.id === recommendedLevelId}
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
        {/* Only while there is something new left in this world. */}
        {counts.new > 0 && (
          <li>
            <Link
              to={practiceNewHref}
              data-testid="practise-world-new"
              className="flex min-h-touch items-center justify-between gap-3 py-2.5 text-sm font-medium text-accent"
            >
              {t("learn.practiseWorldNew")}
              <span className="flex items-center gap-1">
                <span className="tabular-nums text-fg">{counts.new}</span>
                <Chevron />
              </span>
            </Link>
          </li>
        )}
      </ul>
    </details>
  );
}
