// The per-question progress primitive.
//
// `QuestionProgress` is the only thing that gets written when a user answers a
// question, and it is deeply `readonly`, so every function here returns a brand
// new object. No clock access: `now` is always passed in, which is what makes
// both the tests and the sync layer's last-write-wins merge predictable.

import type { AnswerRecord, QuestionId, QuestionProgress } from '@/types';
import { answerOutcome, DEFAULT_EASE, scheduleAnswer } from './scheduler';

/** Shape of `ProgressDoc['progress']`, re-exported so the engine has one name for it. */
export type ProgressMap = Readonly<Record<QuestionId, QuestionProgress>>;

export interface AnswerInput {
  readonly correct: boolean;
  /** Hints revealed for *this* attempt. Added to the lifetime `hintsUsed` counter. */
  readonly hintsUsed: number;
  readonly now: number;
  /**
   * The same-session retry of a question just missed ("again in 3"). Recorded
   * as seen, but it neither lengthens the streak nor moves the schedule — see
   * `scheduleAnswer`.
   */
  readonly retry?: boolean;
}

function nonNegativeInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

/** A zeroed row. `dueAt: 0` means "due immediately", which is what we want for new questions. */
export function emptyProgress(now: number): QuestionProgress {
  return {
    seen: 0,
    correct: 0,
    wrong: 0,
    consecutiveCorrect: 0,
    hintsUsed: 0,
    lastSeen: 0,
    ease: DEFAULT_EASE,
    dueAt: 0,
    flagged: false,
    note: '',
    updatedAt: now,
  };
}

/**
 * Fold one answer into a progress row.
 *
 * `consecutiveCorrect` is the *clean* streak that drives both the SM-2-lite
 * ladder and the mastery buckets (see `scheduleAnswer` for every case):
 *
 * - a clean right answer lengthens it — past 1 only when it comes about a day
 *   after the previous answer, so "mastered" (2) means remembered overnight;
 * - a right answer after one or two hints resets it: hints buy a correct
 *   answer, not mastery, and two later clean answers earn it back;
 * - a wrong answer, or a "right" one picked after the answer was shown
 *   (`ANSWER_SHOWN_HINTS`), resets it and counts as wrong;
 * - a same-session retry leaves it where it was.
 *
 * `correct` / `wrong` count answers by that same reading, so a copied answer
 * is a wrong one. `hintsUsed` stays a lifetime counter (the sync merge maxes
 * it); mastery no longer reads it.
 *
 * `prev` may be `undefined` so callers can fold over an answer log without
 * pre-seeding the map.
 */
export function recordAnswer(prev: QuestionProgress | undefined, input: AnswerInput): QuestionProgress {
  const base = prev ?? emptyProgress(input.now);
  const hints = nonNegativeInt(input.hintsUsed);
  const outcome = answerOutcome(input.correct, hints);
  const right = outcome !== 'missed';
  const { ease, dueAt, consecutiveCorrect } = scheduleAnswer(base, outcome, input.now, input.retry === true);

  return {
    seen: base.seen + 1,
    correct: base.correct + (right ? 1 : 0),
    wrong: base.wrong + (right ? 0 : 1),
    consecutiveCorrect,
    hintsUsed: base.hintsUsed + hints,
    lastSeen: input.now,
    ease,
    dueAt,
    flagged: base.flagged,
    note: base.note,
    updatedAt: input.now,
  };
}

/** Convenience overload for committing a finished session's `AnswerRecord`s. */
export function applyAnswerRecord(
  prev: QuestionProgress | undefined,
  record: AnswerRecord,
  now: number,
): QuestionProgress {
  return recordAnswer(prev, { correct: record.correct, hintsUsed: record.hintsUsed, now });
}

/** Toggle the "review later" flag. Bumps `updatedAt` so the merge picks it up. */
export function setFlag(
  prev: QuestionProgress | undefined,
  flagged: boolean,
  now: number,
): QuestionProgress {
  const base = prev ?? emptyProgress(now);
  return { ...base, flagged, updatedAt: now };
}

/** Replace the user's private note. Bumps `updatedAt` so the merge picks it up. */
export function setNote(
  prev: QuestionProgress | undefined,
  note: string,
  now: number,
): QuestionProgress {
  const base = prev ?? emptyProgress(now);
  return { ...base, note, updatedAt: now };
}

/** Observed accuracy, or `null` when the question has never been answered. */
export function accuracy(progress: QuestionProgress | undefined): number | null {
  if (progress === undefined || progress.seen === 0) return null;
  return progress.correct / progress.seen;
}
