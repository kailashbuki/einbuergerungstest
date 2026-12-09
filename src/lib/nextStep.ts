// "What should I do next?" — the derivations behind the dashboard's one primary
// action and its Focus list. Pure functions over progress; nothing here reads
// the clock or the store, so every decision is reproducible in a test.

import { allLevels } from './curriculum';
import { categoryStrength, isLevelCleared, type CategoryStrength } from './mastery';
import type { ProgressMap } from './progressModel';
import { pointsToGain, READY_SCORE } from './readiness';
import { DEFAULT_DRILL_SIZE } from './scheduler';
import type { AnswerRecord, Level, Question, SessionResult, StateCode } from '@/types';

/* ───────────────────────────── levels ───────────────────────────── */

/** Answers from the most recent session played on `levelId`, if any. */
export function lastAnswersForLevel(
  sessions: readonly SessionResult[],
  levelId: string,
): readonly AnswerRecord[] | undefined {
  let latest: SessionResult | undefined;
  for (const session of sessions) {
    if (session.levelId !== levelId) continue;
    if (latest === undefined || session.finishedAt > latest.finishedAt) latest = session;
  }
  return latest?.answers;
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
    isLevelCleared(level.questionIds, progress, lastAnswersForLevel(sessions, level.id)),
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
  readonly score: number;
  readonly recommended: Level | undefined;
  /** First level in play order; used for `start` when `recommended` is unset. */
  readonly firstLevel: Level | undefined;
}

/**
 * The dashboard's single primary button. Order matters and is the point:
 *
 * 1. nothing answered → start the first level;
 * 2. anything due for review → review (one drill's worth now, the rest waiting);
 * 3. at or above `READY_SCORE`, or no level left to play → a mock exam;
 * 4. otherwise → continue with the recommended level.
 */
export function nextAction({ answered, dueCount, score, recommended, firstLevel }: NextActionInput): NextAction {
  if (answered <= 0) {
    const level = firstLevel ?? recommended;
    if (level !== undefined) return { kind: 'start', level };
  }
  if (dueCount > 0) {
    const now = Math.min(dueCount, DEFAULT_DRILL_SIZE);
    return { kind: 'review', now, waiting: dueCount - now };
  }
  if (score >= READY_SCORE || recommended === undefined) return { kind: 'mock' };
  return { kind: 'continue', level: recommended };
}

/* ─────────────────────────── topic ranking ─────────────────────────── */

export type RankedTopic = CategoryStrength & {
  /** Expected exam points gained if every question in the topic were mastered. */
  readonly gain: number;
};

/**
 * Every topic, ranked by exam points to gain — not by percentage, so a
 * 171-question topic half mastered outranks a 9-question one barely started.
 * Equal gains (in practice: topics with nothing left to gain) go by slug, so
 * the order is stable.
 */
export function topicsByGain(deck: readonly Question[], progress: ProgressMap): readonly RankedTopic[] {
  return categoryStrength(deck, progress)
    .map((row) => ({ ...row, gain: pointsToGain(deck.filter((q) => q.category === row.category), progress) }))
    .sort((a, b) => b.gain - a.gain || (a.category < b.category ? -1 : 1));
}
