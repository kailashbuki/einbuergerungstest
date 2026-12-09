import { describe, expect, it } from 'vitest';
import type { CategoryId } from '@/data/categories';
import type { QuestionProgress, SessionResult } from '@/types';
import { allLevels } from './curriculum';
import { activeDeck } from './deck';
import { categoryStrength } from './mastery';
import { lastAnswersForLevel, levelProgress, nextAction, topicsByGain } from './nextStep';
import { emptyProgress, type ProgressMap } from './progressModel';
import { pointsToGain, READY_SCORE } from './readiness';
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
/** Far past the mastered target: nothing left to gain. */
const SOLID = prog({ seen: 12, correct: 12, consecutiveCorrect: 12, lastSeen: T0, dueAt: T0 + 1000 });

function questionsOf(category: CategoryId) {
  return deck.filter((q) => q.category === category);
}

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

describe('topicsByGain', () => {
  it('ranks by points to gain, not by percentage', () => {
    const rows = categoryStrength(deck, {});
    const biggest = [...rows].sort((a, b) => b.total - a.total)[0]!;
    const smallest = [...rows].sort((a, b) => a.total - b.total)[0]!;
    // Half-master the biggest topic so its *percentage* beats the untouched
    // smallest one, while its remaining points still dwarf it.
    const progress: ProgressMap = Object.fromEntries(
      questionsOf(biggest.category)
        .slice(0, Math.floor(biggest.total / 2))
        .map((q) => [q.id, MASTERED]),
    );
    const ranked = topicsByGain(deck, progress);
    const at = (c: CategoryId) => ranked.findIndex((r) => r.category === c);
    expect(ranked.find((r) => r.category === biggest.category)!.strength).toBeGreaterThan(
      ranked.find((r) => r.category === smallest.category)!.strength,
    );
    expect(at(biggest.category)).toBeLessThan(at(smallest.category));
  });

  it('lists every topic once, each with the points its own questions would add, highest first', () => {
    const ranked = topicsByGain(deck, {});
    expect(ranked.map((r) => r.category).sort()).toEqual(categoryStrength(deck, {}).map((r) => r.category).sort());
    for (const row of ranked) expect(row.gain).toBeCloseTo(pointsToGain(questionsOf(row.category), {}), 9);
    for (let i = 1; i < ranked.length; i++) expect(ranked[i - 1]!.gain).toBeGreaterThanOrEqual(ranked[i]!.gain);
  });

  it('puts a fully learned topic last, with nothing to gain', () => {
    const topic = categoryStrength(deck, {})[0]!;
    const progress: ProgressMap = Object.fromEntries(questionsOf(topic.category).map((q) => [q.id, SOLID]));
    const ranked = topicsByGain(deck, progress);
    expect(ranked[ranked.length - 1]!.category).toBe(topic.category);
    expect(ranked[ranked.length - 1]!.gain).toBe(0);
  });

  it('orders topics with equal gain by slug, so the list never reshuffles', () => {
    const progress: ProgressMap = Object.fromEntries(deck.map((q) => [q.id, SOLID]));
    const ranked = topicsByGain(deck, progress).map((r) => r.category);
    expect(ranked).toEqual([...ranked].sort());
  });
});
