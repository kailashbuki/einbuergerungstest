import { describe, expect, it } from 'vitest';
import type { QuestionProgress, SessionResult } from '@/types';
import { allLevels } from './curriculum';
import { activeDeck } from './deck';
import { lastAnswersForLevel, levelProgress, nextAction } from './nextStep';
import { emptyProgress, type ProgressMap } from './progressModel';
import { READY_SCORE } from './readiness';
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
  const base = { answered: 40, dueCount: 0, score: 15, recommended: second, firstLevel: first };

  it('starts the first level when nothing has been answered', () => {
    expect(nextAction({ ...base, answered: 0, recommended: undefined })).toEqual({ kind: 'start', level: first });
  });

  it('puts due reviews ahead of new material and ahead of a mock, even when ready', () => {
    expect(nextAction({ ...base, dueCount: 1 }).kind).toBe('review');
    expect(nextAction({ ...base, dueCount: 1, score: 30 }).kind).toBe('review');
  });

  it('offers one drill of reviews now and says how many are still waiting', () => {
    expect(nextAction({ ...base, dueCount: 149 })).toEqual({ kind: 'review', now: DEFAULT_DRILL_SIZE, waiting: 139 });
    expect(nextAction({ ...base, dueCount: 3 })).toEqual({ kind: 'review', now: 3, waiting: 0 });
  });

  it('continues with the recommended level below the ready score', () => {
    expect(nextAction({ ...base, score: READY_SCORE - 0.01 })).toEqual({ kind: 'continue', level: second });
  });

  it('switches to a mock exam exactly at the ready score', () => {
    expect(nextAction({ ...base, score: READY_SCORE })).toEqual({ kind: 'mock' });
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

describe('lastAnswersForLevel', () => {
  it('takes the most recent session for that level only', () => {
    const mk = (id: string, levelId: string, finishedAt: number) =>
      ({ id, levelId, finishedAt, answers: [{ questionId: id }] }) as unknown as SessionResult;
    const sessions = [mk('old', 'x', 1), mk('new', 'x', 3), mk('other', 'y', 9)];
    expect(lastAnswersForLevel(sessions, 'x')?.[0]?.questionId).toBe('new');
    expect(lastAnswersForLevel(sessions, 'z')).toBeUndefined();
  });
});

/* ───────────────────────────── focusAreas ───────────────────────────── */
