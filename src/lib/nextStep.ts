// "What should I do next?" — the derivations behind the dashboard's one primary
// action and its Focus list. Pure functions over progress; nothing here reads
// the clock or the store, so every decision is reproducible in a test.

import type { CategoryId } from '@/data/categories';
import { allLevels } from './curriculum';
import { categoryStrength, isLevelCleared } from './mastery';
import type { ProgressMap } from './progressModel';
import { pointsToGain, READY_SCORE } from './readiness';
import { buildNemesis, DEFAULT_DRILL_SIZE } from './scheduler';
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

/* ─────────────────────────── focus areas ─────────────────────────── */

/** Below this, the gain rounds to "+0.0" and the row would be noise. */
export const MIN_FOCUS_GAIN = 0.05;
/** Rows on the dashboard. */
export const FOCUS_LIMIT = 4;

export type FocusArea =
  | {
      readonly kind: 'category';
      readonly category: CategoryId;
      readonly count: number;
      /** Questions in the topic whose last answer was wrong (the ladder's "missed"). */
      readonly missed: number;
      readonly gain: number;
    }
  | { readonly kind: 'nemesis'; readonly count: number; readonly gain: number }
  | { readonly kind: 'flagged'; readonly count: number; readonly gain: number };

const KIND_ORDER: Readonly<Record<FocusArea['kind'], number>> = { nemesis: 0, flagged: 1, category: 2 };

function compareFocus(a: FocusArea, b: FocusArea): number {
  if (a.gain !== b.gain) return b.gain - a.gain;
  if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  if (a.count !== b.count) return b.count - a.count;
  const ak = a.kind === 'category' ? a.category : a.kind;
  const bk = b.kind === 'category' ? b.category : b.kind;
  return ak < bk ? -1 : ak > bk ? 1 : 0;
}

/**
 * Where the exam points are: every topic, plus the nemesis and flagged sets,
 * ranked by expected points gained if mastered — not by percentage, so a
 * 171-question topic at 48% outranks a 9-question one at 37%.
 *
 * The flagged set is the one row the user chose themselves, so when it exists
 * and has something to gain it always gets a slot (replacing the last row)
 * rather than being ranked out of sight.
 */
export function focusAreas(
  deck: readonly Question[],
  progress: ProgressMap,
  limit: number = FOCUS_LIMIT,
): readonly FocusArea[] {
  if (limit <= 0) return [];

  const areas: FocusArea[] = [];
  for (const row of categoryStrength(deck, progress)) {
    const questions = deck.filter((q) => q.category === row.category);
    areas.push({
      kind: 'category',
      category: row.category,
      count: row.total,
      missed: row.counts.learning,
      gain: pointsToGain(questions, progress),
    });
  }
  const nemesis = buildNemesis(deck, progress, deck.length);
  if (nemesis.length > 0) areas.push({ kind: 'nemesis', count: nemesis.length, gain: pointsToGain(nemesis, progress) });
  const flagged = deck.filter((q) => progress[q.id]?.flagged === true);
  if (flagged.length > 0) areas.push({ kind: 'flagged', count: flagged.length, gain: pointsToGain(flagged, progress) });

  const ranked = areas.filter((a) => a.gain >= MIN_FOCUS_GAIN).sort(compareFocus);
  const top = ranked.slice(0, limit);
  const flaggedArea = ranked.find((a) => a.kind === 'flagged');
  if (flaggedArea !== undefined && !top.includes(flaggedArea)) top[top.length - 1] = flaggedArea;
  return top;
}
