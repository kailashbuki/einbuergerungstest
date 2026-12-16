import { describe, expect, it } from 'vitest';
import type { QuestionProgress, SessionResult } from '@/types';
import { allLevels } from './curriculum';
import { activeDeck } from './deck';
import { bestAnswersForLevel, levelProgress, nextAction } from './nextStep';
import { emptyProgress, type ProgressMap } from './progressModel';
import { DEFAULT_DRILL_SIZE } from './scheduler';

const T0 = Date.UTC(2026, 5, 10, 18, 0, 0);
const STATE = 'BW' as const;
const deck = activeDeck(STATE);
const levels = allLevels(STATE);
const first = levels[0]!;
const second = levels[1]!;

function prog(overrides: Partial<QuestionProgress> = {}): QuestionProgress {
  return { ...emptyProgress(T0), ...overrides };
}
const MASTERED = prog({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: T0, dueAt: T0 + 1000 });


/* ───────────────────────────── nextAction ───────────────────────────── */

describe('nextAction', () => {
  const base = { answered: 40, dueCount: 0, predictedToPass: false, recommended: second, firstLevel: first };

  it('starts the first level when nothing has been answered', () => {
    expect(nextAction({ ...base, answered: 0, recommended: undefined })).toEqual({ kind: 'start', level: first });
  });

  it('puts due reviews ahead of new material and ahead of a mock, even when ready', () => {
    expect(nextAction({ ...base, dueCount: 1 }).kind).toBe('review');
    expect(nextAction({ ...base, dueCount: 1, predictedToPass: true }).kind).toBe('review');
  });

  it('offers one drill of reviews now and says how many are still waiting', () => {
    expect(nextAction({ ...base, dueCount: 149 })).toEqual({ kind: 'review', now: DEFAULT_DRILL_SIZE, waiting: 139 });
    expect(nextAction({ ...base, dueCount: 3 })).toEqual({ kind: 'review', now: 3, waiting: 0 });
  });

  it('continues with the recommended level until predicted to pass', () => {
    expect(nextAction({ ...base, predictedToPass: false })).toEqual({ kind: 'continue', level: second });
  });

  it('switches to a mock exam once predicted to pass', () => {
    expect(nextAction({ ...base, predictedToPass: true })).toEqual({ kind: 'mock' });
  });

  it('suggests a mock once there is no level left to play', () => {
    expect(nextAction({ ...base, recommended: undefined })).toEqual({ kind: 'mock' });
  });
});

/* ───────────────────────────── levelProgress ─────────────────────────── */

describe('levelProgress', () => {
  it('recommends the first level when nothing is cleared', () => {
    const result = levelProgress(STATE, {}, []);
    expect(result.clearedCount).toBe(0);
    expect(result.totalLevels).toBe(levels.length);
    expect(result.recommended?.id).toBe(first.id);
  });

  it('recommends the level after the furthest one cleared', () => {
    const progress: ProgressMap = Object.fromEntries(first.questionIds.map((id) => [id, MASTERED]));
    const result = levelProgress(STATE, progress, []);
    expect(result.clearedCount).toBe(1);
    expect(result.recommended?.id).toBe(second.id);
  });

  it('counts a level cleared by its last session even without live progress', () => {
    const session: SessionResult = {
      id: 's1',
      mode: 'level',
      levelId: first.id,
      state: STATE,
      startedAt: T0,
      finishedAt: T0 + 1,
      answers: first.questionIds.map((questionId) => ({ questionId, chosen: 'a', correct: true, hintsUsed: 0, ms: 1 })),
      xpEarned: 0,
    } as unknown as SessionResult;
    expect(levelProgress(STATE, {}, [session]).recommended?.id).toBe(second.id);
  });

  it('still recommends something when the last level in play order (Heimat) is cleared first', () => {
    const heimat = levels[levels.length - 1]!;
    const progress: ProgressMap = Object.fromEntries(heimat.questionIds.map((id) => [id, MASTERED]));
    const result = levelProgress(STATE, progress, []);
    expect(result.clearedCount).toBe(1);
    expect(result.recommended?.id).toBe(first.id);
  });

  it('moves on past a gap rather than going back to it', () => {
    const third = levels[2]!;
    const fourth = levels[3]!;
    const progress: ProgressMap = Object.fromEntries(
      [...first.questionIds, ...third.questionIds].map((id) => [id, MASTERED]),
    );
    expect(levelProgress(STATE, progress, []).recommended?.id).toBe(fourth.id);
  });

  it('recommends nothing once every level is cleared', () => {
    const progress: ProgressMap = Object.fromEntries(deck.map((q) => [q.id, MASTERED]));
    expect(levelProgress(STATE, progress, []).recommended).toBeUndefined();
  });
});

describe('bestAnswersForLevel', () => {
  const level = { id: 'x', questionIds: ['q1', 'q2', 'q3', 'q4'] };
  const mk = (
    id: string,
    levelId: string,
    finishedAt: number,
    right: readonly string[],
    wrong: readonly string[] = [],
  ) =>
    ({
      id,
      levelId,
      finishedAt,
      answers: [
        ...right.map((questionId) => ({ questionId, chosen: 'a', correct: true, hintsUsed: 0, ms: 1 })),
        ...wrong.map((questionId) => ({ questionId, chosen: 'b', correct: false, hintsUsed: 0, ms: 1 })),
      ],
    }) as unknown as SessionResult;

  it('takes the run that got the most of the level right, not the latest', () => {
    const full = mk('full', 'x', 1, ['q1', 'q2', 'q3'], ['q4']);
    const replay = mk('replay', 'x', 5, ['q1'], ['q2']);
    const best = bestAnswersForLevel([full, replay, mk('other', 'y', 9, ['q1', 'q2', 'q3', 'q4'])], level);
    expect(best).toBe(full.answers);
    expect(bestAnswersForLevel([full], { id: 'z', questionIds: ['q1'] })).toBeUndefined();
  });

  it('prefers the latest of equally good runs', () => {
    const a = mk('a', 'x', 1, ['q1', 'q2']);
    const b = mk('b', 'x', 2, ['q3', 'q4']);
    expect(bestAnswersForLevel([b, a], level)).toBe(b.answers);
  });

  it('keeps a level cleared after a short replay that went badly', () => {
    const progressAll: ProgressMap = Object.fromEntries(
      first.questionIds.map((id) => [
        id,
        prog({ seen: 1, correct: 1, consecutiveCorrect: 1, lastSeen: T0, dueAt: T0 + 1 }),
      ]),
    );
    const full = mk('full', first.id, 1, first.questionIds);
    // A later replay misses two; live progress now has them wrong.
    const [m1, m2] = first.questionIds;
    const replay = mk('replay', first.id, 5, [], [m1!, m2!]);
    const live: ProgressMap = {
      ...progressAll,
      [m1!]: prog({ seen: 2, correct: 1, wrong: 1, lastSeen: T0, dueAt: T0 + 1 }),
      [m2!]: prog({ seen: 2, correct: 1, wrong: 1, lastSeen: T0, dueAt: T0 + 1 }),
    };
    // Drop enough live progress that only the full run can clear it.
    const weak: ProgressMap = Object.fromEntries(
      Object.entries(live).map(([id, p]) => [id, { ...p, consecutiveCorrect: 0 }]),
    );
    expect(levelProgress(STATE, weak, [full, replay]).clearedCount).toBe(1);
  });
});

/* ───────────────────────────── focusAreas ───────────────────────────── */
