import { describe, expect, it } from 'vitest';
import type { AnswerRecord, Question, QuestionId, QuestionProgress } from '@/types';
import { activeDeck } from './deck';
import { emptyProgress, recordAnswer, type ProgressMap } from './progressModel';
import { DAY_MS, MINUTE_MS } from './scheduler';
import {
  CLEAR_THRESHOLD,
  categoryStrength,
  isCleanAnswer,
  isLevelCleared,
  sessionTally,
  untriedCount,
  levelProgressPercent,
  masteryCounts,
  masteryOf,
} from './mastery';

/** Fixed clock: 2026-01-20T12:00:00Z. */
const T0 = Date.UTC(2026, 0, 20, 12, 0, 0);

function prog(overrides: Partial<QuestionProgress> = {}): QuestionProgress {
  return { ...emptyProgress(T0), ...overrides };
}

/** A question that has been answered `streak` times in a row, optionally with hints. */
function streak(consecutiveCorrect: number, hintsUsed = 0): QuestionProgress {
  return prog({
    seen: consecutiveCorrect,
    correct: consecutiveCorrect,
    wrong: 0,
    consecutiveCorrect,
    hintsUsed,
    lastSeen: T0,
    dueAt: T0 + 1000,
  });
}

const DECK: readonly Question[] = activeDeck('BW');
const LEVEL: readonly QuestionId[] = DECK.slice(0, 10).map((q) => q.id);

function answer(questionId: QuestionId, correct: boolean): AnswerRecord {
  return { questionId, chosen: correct ? 'a' : 'b', correct, hintsUsed: 0, ms: 3000 };
}

function levelId(index: number): QuestionId {
  const id = LEVEL[index];
  if (id === undefined) throw new Error(`level fixture has no index ${index}`);
  return id;
}

/** Give the first `count` questions of the level the supplied progress. */
function firstN(count: number, value: QuestionProgress): ProgressMap {
  const entries: [QuestionId, QuestionProgress][] = [];
  for (let i = 0; i < count; i += 1) entries.push([levelId(i), value]);
  return Object.fromEntries(entries);
}

describe('masteryOf', () => {
  it('treats missing and unseen progress as new', () => {
    expect(masteryOf(undefined)).toBe('new');
    expect(masteryOf(emptyProgress(T0))).toBe('new');
    // Defensive: a row with counters but seen === 0 is still "new".
    expect(masteryOf(prog({ consecutiveCorrect: 5, seen: 0 }))).toBe('new');
  });

  it('is learning when the last answer was wrong', () => {
    expect(masteryOf(prog({ seen: 1, wrong: 1, lastSeen: T0 }))).toBe('learning');
    expect(masteryOf(prog({ seen: 9, correct: 8, wrong: 1, consecutiveCorrect: 0, lastSeen: T0 }))).toBe(
      'learning',
    );
  });

  it('is familiar at exactly one consecutive correct', () => {
    expect(masteryOf(streak(1))).toBe('familiar');
  });

  it('is mastered at exactly two consecutive correct with no hints', () => {
    expect(masteryOf(streak(2))).toBe('mastered');
    expect(masteryOf(streak(7))).toBe('mastered');
  });

  it('reads the clean streak, not the lifetime hint counter: a hint long ago does not block mastery', () => {
    expect(masteryOf(streak(2, 1))).toBe('mastered');
    expect(masteryOf(streak(1, 4))).toBe('familiar');
  });

  /** Folds answers `(correct, hints, at)` through the real `recordAnswer`. */
  const play = (...steps: readonly (readonly [boolean, number, number])[]): QuestionProgress | undefined =>
    steps.reduce<QuestionProgress | undefined>(
      (p, [correct, hintsUsed, now]) => recordAnswer(p, { correct, hintsUsed, now }),
      undefined,
    );

  it('a hinted answer resets the streak; two later clean answers, a day apart, earn mastery back', () => {
    const mastered = play([true, 0, T0], [true, 0, T0 + DAY_MS]);
    expect(masteryOf(mastered)).toBe('mastered');
    const hinted = recordAnswer(mastered, { correct: true, hintsUsed: 1, now: T0 + 3 * DAY_MS });
    expect(masteryOf(hinted)).toBe('learning');
    const once = recordAnswer(hinted, { correct: true, hintsUsed: 0, now: T0 + 4 * DAY_MS });
    expect(masteryOf(once)).toBe('familiar');
    expect(masteryOf(recordAnswer(once, { correct: true, hintsUsed: 0, now: T0 + 5 * DAY_MS }))).toBe('mastered');
  });

  it('is not mastered ten minutes after first sight: the second clean answer must come about a day later', () => {
    expect(masteryOf(play([true, 0, T0], [true, 0, T0 + 10 * MINUTE_MS]))).toBe('familiar');
    expect(masteryOf(play([true, 0, T0], [true, 0, T0 + 10 * MINUTE_MS], [true, 0, T0 + 2 * DAY_MS]))).toBe('mastered');
  });

  it('an answer picked after the answer was shown is a miss', () => {
    expect(masteryOf(play([true, 3, T0]))).toBe('learning');
    expect(masteryOf(play([true, 0, T0], [true, 3, T0 + DAY_MS]))).toBe('learning');
  });
});

describe('masteryCounts', () => {
  it('counts every deck question exactly once', () => {
    const counts = masteryCounts(DECK, {});
    expect(counts).toEqual({ new: 310, learning: 0, familiar: 0, mastered: 0 });
  });

  it('splits the deck across all four buckets', () => {
    const progress: ProgressMap = {
      [levelId(0)]: prog({ seen: 1, wrong: 1, lastSeen: T0 }),
      [levelId(1)]: streak(1),
      [levelId(2)]: streak(1, 4),
      [levelId(3)]: streak(2),
      [levelId(4)]: streak(5),
    };
    expect(masteryCounts(DECK, progress)).toEqual({
      new: 305,
      learning: 1,
      familiar: 2,
      mastered: 2,
    });
  });
});

describe('levelProgressPercent / isLevelCleared', () => {
  it('clears at exactly 7/10 and not at 6/10', () => {
    expect(CLEAR_THRESHOLD).toBe(0.7);

    const wrong = prog({ seen: 1, correct: 0, wrong: 1, consecutiveCorrect: 0 });
    const allTried = (right: number): ProgressMap => ({ ...firstN(10, wrong), ...firstN(right, streak(1)) });

    const seven = allTried(7);
    expect(levelProgressPercent(LEVEL, seven)).toBe(70);
    expect(isLevelCleared(LEVEL, seven)).toBe(true);

    const six = allTried(6);
    expect(levelProgressPercent(LEVEL, six)).toBe(60);
    expect(isLevelCleared(LEVEL, six)).toBe(false);
  });

  it('needs every question answered at least once, however many are right', () => {
    // 9 of 10 right, one never answered: not cleared.
    expect(isLevelCleared(LEVEL, firstN(9, streak(1)))).toBe(false);
    expect(untriedCount(LEVEL, firstN(9, streak(1)))).toBe(1);
    expect(isLevelCleared(LEVEL, firstN(10, streak(1)))).toBe(true);
  });

  it('is 0 for an untouched level and 100 when all current', () => {
    expect(levelProgressPercent(LEVEL, {})).toBe(0);
    expect(levelProgressPercent(LEVEL, firstN(10, streak(1)))).toBe(100);
    expect(levelProgressPercent([], {})).toBe(0);
    expect(isLevelCleared([], {})).toBe(false);
  });

  it('does not count a question whose last answer was wrong', () => {
    const progress: ProgressMap = {
      ...firstN(7, streak(1)),
      [levelId(0)]: prog({ seen: 4, correct: 3, wrong: 1, consecutiveCorrect: 0, lastSeen: T0 }),
    };
    expect(levelProgressPercent(LEVEL, progress)).toBe(60);
    expect(isLevelCleared(LEVEL, progress)).toBe(false);
  });

  it('can be cleared by a past pass alone', () => {
    // A pass over every question, 8 right: cleared.
    const pass = LEVEL.map((id, i) => answer(id, i < 8));
    expect(isLevelCleared(LEVEL, {}, pass)).toBe(true);
    expect(
      isLevelCleared(
        LEVEL,
        {},
        LEVEL.map((id, i) => answer(id, i < 6)),
      ),
    ).toBe(false);
    // 8 right but 2 never reached: not cleared.
    expect(
      isLevelCleared(
        LEVEL,
        {},
        LEVEL.slice(0, 8).map((id) => answer(id, true)),
      ),
    ).toBe(false);
  });
});

describe('session counting', () => {
  const rec = (questionId: QuestionId, correct: boolean, hintsUsed = 0): AnswerRecord => ({
    questionId,
    chosen: correct ? 'a' : 'b',
    correct,
    hintsUsed,
    ms: 1000,
  });

  it('a clean answer is right; hinted or copied ones are not', () => {
    expect(isCleanAnswer(rec('x', true))).toBe(true);
    expect(isCleanAnswer(rec('x', true, 1))).toBe(false);
    expect(isCleanAnswer(rec('x', true, 3))).toBe(false);
    expect(isCleanAnswer(rec('x', false))).toBe(false);
  });

  it('counts questions, not attempts: a missed question retried right is still missed', () => {
    const [a, b, c, d] = [levelId(0), levelId(1), levelId(2), levelId(3)];
    const answers = [rec(a, true), rec(b, false), rec(c, true, 3), rec(d, true), rec(b, true)];
    expect(sessionTally(answers)).toEqual({ total: 4, right: 2, missedIds: [b, c] });
  });

  it('a retry does not help a pass clear the level', () => {
    // 6 right, 4 wrong then right on retry: 60%, not 100%.
    const answers = [...LEVEL.map((id, i) => answer(id, i < 6)), ...LEVEL.slice(6).map((id) => answer(id, true))];
    expect(isLevelCleared(LEVEL, {}, answers)).toBe(false);
  });

  it('answers copied after the answer was shown do not clear a level', () => {
    const answers = LEVEL.map((id, i) => rec(id, true, i < 4 ? 3 : 0));
    expect(isLevelCleared(LEVEL, {}, answers)).toBe(false);
    expect(
      isLevelCleared(
        LEVEL,
        {},
        LEVEL.map((id, i) => rec(id, true, i < 3 ? 3 : 0)),
      ),
    ).toBe(true);
  });
});

describe('categoryStrength', () => {
  it('returns every category present in the deck, weakest first', () => {
    const rows = categoryStrength(DECK, {});
    expect(rows.map((r) => r.category).sort()).toEqual([...new Set(DECK.map((q) => q.category))].sort());
    expect(rows.every((r) => r.strength === 0)).toBe(true);
    // All equally weak, so the tiebreak puts the biggest category first.
    expect(rows[0]?.category).toBe('general');
    expect(rows[0]?.total).toBe(172);
  });

  it('sorts ascending by strength and pushes a mastered category last', () => {
    const target = 'elections';
    const progress: ProgressMap = Object.fromEntries(
      DECK.filter((q) => q.category === target).map((q) => [q.id, streak(3)]),
    );
    const rows = categoryStrength(DECK, progress);

    for (let i = 1; i < rows.length; i += 1) {
      const previous = rows[i - 1];
      const current = rows[i];
      if (previous === undefined || current === undefined) throw new Error('bad row');
      expect(current.strength).toBeGreaterThanOrEqual(previous.strength);
    }

    const last = rows[rows.length - 1];
    expect(last?.category).toBe(target);
    expect(last?.strength).toBe(1);
    expect(last?.counts.mastered).toBe(12);
  });

  it('ranks a half-learned category between an untouched and a mastered one', () => {
    const constitutionIds = DECK.filter((q) => q.category === 'constitution').map((q) => q.id);
    const electionIds = DECK.filter((q) => q.category === 'elections').map((q) => q.id);
    const progress: ProgressMap = {
      ...Object.fromEntries(constitutionIds.map((id) => [id, streak(1)])),
      ...Object.fromEntries(electionIds.map((id) => [id, streak(2)])),
    };
    const rows = categoryStrength(DECK, progress);
    const order = rows.map((r) => r.category);
    expect(order.indexOf('general')).toBeLessThan(order.indexOf('constitution'));
    expect(order.indexOf('constitution')).toBeLessThan(order.indexOf('elections'));
    expect(rows.find((r) => r.category === 'constitution')?.strength).toBeCloseTo(0.65, 10);
  });
});
