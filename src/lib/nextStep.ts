// "What should I do next?" — the derivations behind the dashboard's one primary
// action and its Focus list. Pure functions over progress; nothing here reads
// the clock or the store, so every decision is reproducible in a test.

import { allLevels } from './curriculum';
import { isLevelCleared, passRatio } from './mastery';
import type { ProgressMap } from './progressModel';
import { DEFAULT_DRILL_SIZE } from './scheduler';
import type { AnswerRecord, Level, SessionResult, StateCode } from '@/types';

/* ───────────────────────────── levels ───────────────────────────── */

/**
 * Answers from the best run of this level: the session played on it that got
 * the largest share of its questions right (the latest of equally good ones).
 * `isLevelCleared` takes this as the "pass record", so a level cleared once
 * stays cleared — a short replay that touches two of its questions, or a bad
 * day, does not un-clear it. `undefined` when the level was never played.
 */
export function bestAnswersForLevel(
  sessions: readonly SessionResult[],
  level: Pick<Level, 'id' | 'questionIds'>,
): readonly AnswerRecord[] | undefined {
  let best: SessionResult | undefined;
  let bestRatio = -1;
  for (const session of sessions) {
    if (session.levelId !== level.id) continue;
    const ratio = passRatio(level.questionIds, session.answers);
    if (ratio > bestRatio || (ratio === bestRatio && best !== undefined && session.finishedAt > best.finishedAt)) {
      best = session;
      bestRatio = ratio;
    }
  }
  return best?.answers;
}

export interface LevelProgress {
  readonly clearedCount: number;
  readonly totalLevels: number;
  /**
   * The first uncleared level after the furthest one cleared, in play order;
   * failing that, the first uncleared level anywhere. `undefined` only once
   * every level is cleared.
   */
  readonly recommended: Level | undefined;
}

/**
 * The fallback matters because the Heimat level sits *last* in play order but
 * is often played first (its 10 questions are worth 3 exam points). "The level
 * after the furthest cleared" alone would then recommend nothing at all, and
 * the dashboard would send a user at 12/33 to a mock exam.
 */
export function levelProgress(
  state: StateCode,
  progress: ProgressMap,
  sessions: readonly SessionResult[],
): LevelProgress {
  const levels = allLevels(state);
  const cleared = levels.map((level) =>
    isLevelCleared(level.questionIds, progress, bestAnswersForLevel(sessions, level)),
  );
  const clearedCount = cleared.filter(Boolean).length;
  const lastClearedIndex = cleared.lastIndexOf(true);
  // Everything after the furthest cleared level is uncleared by definition.
  const recommended = levels[lastClearedIndex + 1] ?? levels.find((_, i) => !cleared[i]);
  return { clearedCount, totalLevels: levels.length, recommended };
}

/* ─────────────────────────── next action ─────────────────────────── */

export type NextAction =
  /** Nothing answered yet. */
  | { readonly kind: 'start'; readonly level: Level }
  /** Spaced repetition first: forgetting is the cheapest score to lose. */
  | { readonly kind: 'review'; readonly now: number; readonly waiting: number }
  | { readonly kind: 'continue'; readonly level: Level }
  | { readonly kind: 'mock' };

export interface NextActionInput {
  readonly answered: number;
  /** `dueForReview(...).length`. */
  readonly dueCount: number;
  /** `isPredictedToPass(readiness.passChance)` — the same "ready" as the dashboard title. */
  readonly predictedToPass: boolean;
  readonly recommended: Level | undefined;
  /** First level in play order; used for `start` when `recommended` is unset. */
  readonly firstLevel: Level | undefined;
}

/**
 * The dashboard's single primary button. Order matters and is the point:
 *
 * 1. nothing answered → start the first level;
 * 2. anything due for review → review (one drill's worth now, the rest waiting);
 * 3. predicted to pass (`isPredictedToPass`), or no level left to play → a mock exam;
 * 4. otherwise → continue with the recommended level.
 */
export function nextAction({
  answered,
  dueCount,
  predictedToPass,
  recommended,
  firstLevel,
}: NextActionInput): NextAction {
  if (answered <= 0) {
    const level = firstLevel ?? recommended;
    if (level !== undefined) return { kind: 'start', level };
  }
  if (dueCount > 0) {
    const now = Math.min(dueCount, DEFAULT_DRILL_SIZE);
    return { kind: 'review', now, waiting: dueCount - now };
  }
  if (predictedToPass || recommended === undefined) return { kind: 'mock' };
  return { kind: 'continue', level: recommended };
}
