import { describe, expect, it } from 'vitest';
import type { CategoryId } from '@/data/categories';
import type { QuestionProgress, SessionResult } from '@/types';
import { allLevels } from './curriculum';
import { activeDeck } from './deck';
import { categoryStrength } from './mastery';
import { FOCUS_LIMIT, focusAreas, lastAnswersForLevel, levelProgress, MIN_FOCUS_GAIN, nextAction } from './nextStep';
import { emptyProgress, type ProgressMap } from './progressModel';
import { pointsToGain, READY_SCORE } from './readiness';
import { DEFAULT_DRILL_SIZE, NEMESIS_WRONG_THRESHOLD } from './scheduler';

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

describe('focusAreas', () => {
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

    const areas = focusAreas(deck, progress, 100);
    const big = areas.find((a) => a.kind === 'category' && a.category === biggest.category);
    const small = areas.find((a) => a.kind === 'category' && a.category === smallest.category);
    const strengthOf = (category: string): number => categoryStrength(deck, progress).find((r) => r.category === category)!.strength;
    expect(strengthOf(biggest.category)).toBeGreaterThan(strengthOf(smallest.category));
    expect(areas.indexOf(big!)).toBeLessThan(areas.indexOf(small!));
  });

  it('reports how many of a topic’s questions were missed last time', () => {
    const topic = categoryStrength(deck, {})[0]!;
    const [first, second] = questionsOf(topic.category);
    const progress: ProgressMap = {
      [first!.id]: { ...MASTERED, consecutiveCorrect: 0, wrong: 1 },
      [second!.id]: MASTERED,
    };
    const area = focusAreas(deck, progress, 100).find((a) => a.kind === 'category' && a.category === topic.category);
    expect(area?.kind === 'category' ? area.missed : null).toBe(1);
  });

  it('reports each area’s gain as the points its own questions would add', () => {
    for (const area of focusAreas(deck, {}, 100)) {
      if (area.kind !== 'category') continue;
      expect(area.gain).toBeCloseTo(pointsToGain(questionsOf(area.category), {}), 10);
    }
  });

  it('is sorted by gain, and stops at the limit', () => {
    const areas = focusAreas(deck, {});
    expect(areas).toHaveLength(FOCUS_LIMIT);
    for (let i = 1; i < areas.length; i += 1) expect(areas[i - 1]!.gain).toBeGreaterThanOrEqual(areas[i]!.gain);
  });

  it('always gives the user’s own flagged set a slot, in place of the last row', () => {
    const [q] = deck;
    const areas = focusAreas(deck, { [q!.id]: prog({ flagged: true }) });
    expect(areas).toHaveLength(FOCUS_LIMIT);
    expect(areas[FOCUS_LIMIT - 1]).toMatchObject({ kind: 'flagged', count: 1 });
  });

  it('leaves the flagged set out once it has nothing to gain', () => {
    const [q] = deck;
    const areas = focusAreas(deck, { [q!.id]: { ...SOLID, flagged: true } }, 100);
    expect(areas.some((a) => a.kind === 'flagged')).toBe(false);
  });

  it('includes the nemesis set with its size', () => {
    const missed = prog({ seen: 5, correct: 1, wrong: NEMESIS_WRONG_THRESHOLD + 1, lastSeen: T0 });
    const ids = deck.slice(0, 3).map((q) => q.id);
    const areas = focusAreas(deck, Object.fromEntries(ids.map((id) => [id, missed])), 100);
    expect(areas.find((a) => a.kind === 'nemesis')).toMatchObject({ kind: 'nemesis', count: 3 });
  });

  it('drops a topic that is already fully learned', () => {
    const [row] = categoryStrength(deck, {});
    const progress: ProgressMap = Object.fromEntries(questionsOf(row!.category).map((q) => [q.id, SOLID]));
    const areas = focusAreas(deck, progress, 100);
    expect(areas.some((a) => a.kind === 'category' && a.category === row!.category)).toBe(false);
    expect(areas.every((a) => a.gain >= MIN_FOCUS_GAIN)).toBe(true);
  });

  it('returns nothing for a non-positive limit', () => {
    expect(focusAreas(deck, {}, 0)).toEqual([]);
  });
});
