import { describe, expect, it } from 'vitest';
import { STATE_CODES } from '@/data/states';
import type { QuestionId, QuestionProgress } from '@/types';
import { activeDeck, federalQuestions, stateQuestions } from './deck';
import { emptyProgress, type ProgressMap } from './progressModel';
import { DAY_MS } from './scheduler';
import {
  OUT_OF,
  PASS_MARK,
  bandFor,
  isPredictedToPass,
  outlookFor,
  retention,
  chanceAtLeast,
  drawnCorrectDistribution,
  estimatedSessionsToReady,
  pointsPerQuestion,
  pointsToGain,
  questionGain,
  questionProbability,
  readinessScore,
} from './readiness';

/** Fixed clock: 2026-06-10T18:00:00Z. */
const T0 = Date.UTC(2026, 5, 10, 18, 0, 0);

function prog(overrides: Partial<QuestionProgress> = {}): QuestionProgress {
  return { ...emptyProgress(T0), ...overrides };
}

function mastered(): QuestionProgress {
  return prog({ seen: 2, correct: 2, wrong: 0, consecutiveCorrect: 2, lastSeen: T0, dueAt: T0 + 1000 });
}

function mapFor(ids: readonly QuestionId[], value: QuestionProgress): ProgressMap {
  return Object.fromEntries(ids.map((id) => [id, value]));
}

const FEDERAL_IDS = federalQuestions().map((q) => q.id);

describe('questionProbability', () => {
  it('is a blind 1-in-4 guess for an unseen question', () => {
    expect(questionProbability(undefined)).toBe(0.25);
    expect(questionProbability(emptyProgress(T0))).toBe(0.25);
  });

  it('is monotonic across the mastery buckets for identical history', () => {
    const base = { seen: 4, correct: 3, wrong: 1, lastSeen: T0, dueAt: T0 + 1 };
    const learning = questionProbability(prog({ ...base, consecutiveCorrect: 0 }));
    const familiar = questionProbability(prog({ ...base, consecutiveCorrect: 1 }));
    const clean = questionProbability(prog({ ...base, consecutiveCorrect: 2 }));
    expect(learning).toBeLessThan(familiar);
    expect(familiar).toBeLessThan(clean);
  });

  it('does not age a question before it is due, and never without a clock', () => {
    const p = prog({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: T0, dueAt: T0 + 3 * DAY_MS });
    expect(questionProbability(p, T0 + 3 * DAY_MS)).toBe(questionProbability(p));
    expect(questionProbability(p, T0 + 4 * DAY_MS)).toBeLessThan(questionProbability(p));
  });

  it('a mastered question left long overdue fades toward a guess, never below it', () => {
    const p = prog({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: T0, dueAt: T0 + DAY_MS });
    const fresh = questionProbability(p, T0);
    const month = questionProbability(p, T0 + 31 * DAY_MS);
    const decade = questionProbability(p, T0 + 3650 * DAY_MS);
    expect(fresh).toBeGreaterThan(0.95);
    // p = 1/4 + 3/4 * k * rho, with rho(31 days on a 1-day interval) ~ 0.39.
    const k = (fresh - 0.25) / 0.75;
    expect(month).toBeCloseTo(0.25 + 0.75 * k * retention(DAY_MS, 31 * DAY_MS), 10);
    expect(month).toBeLessThan(0.6);
    expect(decade).toBeGreaterThan(0.25);
    expect(decade).toBeLessThan(0.35);
  });

  it('leaves a guess and a below-guess misconception alone', () => {
    const wrong = prog({ seen: 30, correct: 0, wrong: 30, lastSeen: T0, dueAt: T0 + 1 });
    expect(questionProbability(wrong, T0 + 100 * DAY_MS)).toBe(questionProbability(wrong));
  });

  it('retention: 1 until due, then the FSRS power curve relative to the due date', () => {
    expect(retention(DAY_MS, DAY_MS)).toBe(1);
    expect(retention(60_000, DAY_MS)).toBe(1); // stability is at least a day
    expect(retention(DAY_MS, 3 * DAY_MS)).toBeCloseTo((1 + (19 / 81) * 3) ** -0.5 / 0.9, 10);
    expect(retention(10 * DAY_MS, 20 * DAY_MS)).toBeCloseTo(retention(DAY_MS, 2 * DAY_MS), 10);
    // A clock that cannot be read ages nothing, rather than turning the score into NaN.
    expect(retention(DAY_MS, Number.NaN)).toBe(1);
  });

  it('pulls a mastered-but-historically-shaky question down', () => {
    const shaky = questionProbability(
      prog({ seen: 12, correct: 5, wrong: 7, consecutiveCorrect: 2, lastSeen: T0, dueAt: T0 + 1 }),
    );
    expect(shaky).toBeLessThan(questionProbability(mastered()));
    expect(shaky).toBeGreaterThan(0.25);
  });

  it('never leaves the [0.1, 0.99] band', () => {
    const hopeless = questionProbability(
      prog({ seen: 30, correct: 0, wrong: 30, consecutiveCorrect: 0, lastSeen: T0, dueAt: T0 + 1 }),
    );
    const perfect = questionProbability(
      prog({ seen: 40, correct: 40, consecutiveCorrect: 40, lastSeen: T0, dueAt: T0 + 1 }),
    );
    expect(hopeless).toBeGreaterThanOrEqual(0.1);
    expect(hopeless).toBeLessThan(0.25);
    expect(perfect).toBeLessThanOrEqual(0.99);
  });
});

describe('readinessScore', () => {
  it('is 8.25 / 33 with no progress at all — a pure 25% guess', () => {
    const r = readinessScore('BW', {});
    expect(r.score).toBe(8.25);
    expect(r.outOf).toBe(33);
    expect(r.passMark).toBe(17);
    expect(r.federalComponent).toBe(7.5);
    expect(r.stateComponent).toBe(0.75);
    expect(r.band).toBe('notReady');
    expect(r.confidence).toBe(0);
    expect(OUT_OF).toBe(33);
    expect(PASS_MARK).toBe(17);
  });

  it('is >= 32 and solid once the whole active deck is mastered', () => {
    const progress = mapFor(
      activeDeck('BW').map((q) => q.id),
      mastered(),
    );
    const r = readinessScore('BW', progress);
    expect(r.score).toBeGreaterThanOrEqual(32);
    expect(r.score).toBeLessThanOrEqual(33);
    expect(r.band).toBe('solid');
    expect(r.confidence).toBe(1);
  });

  it('moves by at most ~3 points when only the 10 state questions are mastered', () => {
    const baseline = readinessScore('BW', {}).score;
    const progress = mapFor(
      stateQuestions('BW').map((q) => q.id),
      mastered(),
    );
    const boosted = readinessScore('BW', progress);
    expect(boosted.score).toBeGreaterThan(baseline);
    expect(boosted.score - baseline).toBeLessThanOrEqual(3);
    expect(boosted.federalComponent).toBe(7.5); // untouched
    expect(boosted.stateComponent).toBeGreaterThan(2.9);
  });

  it('caps the federal component at 30 and the state component at 3', () => {
    const everything = mapFor(
      activeDeck('BW').map((q) => q.id),
      prog({ seen: 40, correct: 40, consecutiveCorrect: 40, lastSeen: T0, dueAt: T0 + 1 }),
    );
    const r = readinessScore('BW', everything);
    expect(r.federalComponent).toBeLessThanOrEqual(30);
    expect(r.stateComponent).toBeLessThanOrEqual(3);
    expect(r.score).toBeLessThanOrEqual(33);
  });

  it('never drops below 0', () => {
    const awful = mapFor(
      activeDeck('BW').map((q) => q.id),
      prog({ seen: 20, correct: 0, wrong: 20, consecutiveCorrect: 0, lastSeen: T0, dueAt: T0 + 1 }),
    );
    const r = readinessScore('BW', awful);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThan(8.25);
    expect(r.band).toBe('notReady');
  });

  it('changes with the selected state while federal progress stays put', () => {
    const progress = mapFor([...FEDERAL_IDS, ...stateQuestions('BY').map((q) => q.id)], mastered());
    const bavaria = readinessScore('BY', progress);
    const baden = readinessScore('BW', progress);

    expect(bavaria.federalComponent).toBe(baden.federalComponent);
    expect(bavaria.score).toBeGreaterThan(baden.score);
    expect(baden.stateComponent).toBe(0.75); // BW's 10 questions untouched
    expect(bavaria.stateComponent).toBeGreaterThan(2.9);
  });

  it('reflects only the active state for all 16 states', () => {
    for (const state of STATE_CODES) {
      const progress = mapFor(
        stateQuestions(state).map((q) => q.id),
        mastered(),
      );
      const r = readinessScore(state, progress);
      expect(r.stateComponent).toBeGreaterThan(2.9);
      expect(r.federalComponent).toBe(7.5);
      expect(r.score).toBeLessThanOrEqual(33);
    }
  });

  it('reports rising confidence as questions get answered', () => {
    const half = mapFor(FEDERAL_IDS.slice(0, 155), mastered());
    const r = readinessScore('BW', half);
    expect(r.confidence).toBeGreaterThan(0.4);
    expect(r.confidence).toBeLessThan(0.6);
  });
});

describe('bandFor', () => {
  it('uses the 17-point pass mark as the notReady boundary', () => {
    expect(bandFor(0)).toBe('notReady');
    expect(bandFor(16.99)).toBe('notReady');
    expect(bandFor(17)).toBe('borderline');
    expect(bandFor(20.99)).toBe('borderline');
    expect(bandFor(21)).toBe('ready');
    expect(bandFor(27.99)).toBe('ready');
    expect(bandFor(28)).toBe('solid');
    expect(bandFor(33)).toBe('solid');
  });
});

describe('estimatedSessionsToReady', () => {
  it('is a positive number of sessions from a cold start', () => {
    const estimate = estimatedSessionsToReady('BW', {});
    expect(estimate).not.toBeNull();
    expect(estimate ?? 0).toBeGreaterThan(0);
  });

  it('shrinks as the user improves', () => {
    const cold = estimatedSessionsToReady('BW', {}) ?? 0;
    const warm = estimatedSessionsToReady('BW', mapFor(FEDERAL_IDS.slice(0, 80), mastered())) ?? 0;
    expect(warm).toBeGreaterThan(0);
    expect(warm).toBeLessThan(cold);
  });

  it('is null once the user is ready', () => {
    const progress = mapFor(
      activeDeck('BW').map((q) => q.id),
      mastered(),
    );
    expect(isPredictedToPass(readinessScore('BW', progress).passChance)).toBe(true);
    expect(estimatedSessionsToReady('BW', progress)).toBeNull();
  });

  it('targets the same "ready" as the title: null exactly when the outlook says likely to pass', () => {
    // Sweep the number of mastered federal questions across the boundary.
    for (const n of [100, 120, 130, 140, 150, 160, 200]) {
      const progress = mapFor(FEDERAL_IDS.slice(0, n), mastered());
      const outlook = outlookFor(readinessScore('BW', progress).passChance);
      const ready = outlook === 'likely' || outlook === 'veryLikely';
      expect(estimatedSessionsToReady('BW', progress) === null).toBe(ready);
    }
  });

  it('counts the sessions it takes to be predicted to pass, not to reach a score', () => {
    const progress = mapFor(FEDERAL_IDS.slice(0, 100), mastered());
    const estimate = estimatedSessionsToReady('BW', progress) ?? 0;
    expect(estimate).toBeGreaterThan(0);
    // Mastering about estimate × 5 more questions (best payoff first) is ready;
    // about half that is not.
    const state = stateQuestions('BW').map((q) => q.id);
    const more = (count: number) => {
      const extra = [...state, ...FEDERAL_IDS.slice(100)].slice(0, count);
      return { ...progress, ...mapFor(extra, mastered()) };
    };
    expect(isPredictedToPass(readinessScore('BW', more(estimate * 5)).passChance)).toBe(true);
    expect(isPredictedToPass(readinessScore('BW', more(Math.floor((estimate * 5) / 2))).passChance)).toBe(false);
  });

  it('ages the estimate with the clock: a month off makes it longer', () => {
    const progress = mapFor(
      FEDERAL_IDS.slice(0, 150),
      prog({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: T0, dueAt: T0 + DAY_MS }),
    );
    const now = estimatedSessionsToReady('BW', progress, T0) ?? 0;
    const later = estimatedSessionsToReady('BW', progress, T0 + 30 * DAY_MS) ?? 0;
    expect(later).toBeGreaterThan(now);
  });
});

describe('points to gain', () => {
  it('weights a federal question at 30/300 and a state question at 3/10', () => {
    const [federal] = federalQuestions();
    const [state] = stateQuestions('BW');
    expect(federal).toBeDefined();
    expect(state).toBeDefined();
    expect(pointsPerQuestion(federal!)).toBeCloseTo(0.1, 10);
    expect(pointsPerQuestion(state!)).toBeCloseTo(0.3, 10);
  });

  it('adds up, over the whole cold deck, to exactly the gap between 8.25 and a fully mastered score', () => {
    const deck = activeDeck('BW');
    const fromCold = pointsToGain(deck, {});
    const target = readinessScore(
      'BW',
      mapFor(
        deck.map((q) => q.id),
        mastered(),
      ),
    ).score;
    expect(fromCold).toBeCloseTo(target - readinessScore('BW', {}).score, 1);
  });

  it('is zero, never negative, for a question already past the mastered target', () => {
    const [q] = federalQuestions();
    const strong = prog({ seen: 12, correct: 12, consecutiveCorrect: 12, lastSeen: T0, dueAt: T0 + 1000 });
    expect(questionGain(q!, { [q!.id]: strong })).toBe(0);
  });

  it('counts a question once even if it is passed twice', () => {
    const [q] = federalQuestions();
    expect(pointsToGain([q!, q!], {})).toBeCloseTo(questionGain(q!, {}), 10);
  });
});

describe('pass chance', () => {
  const close = (actual: readonly number[], expected: readonly number[]) =>
    actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 10));

  it('is the binomial when every question is equally likely', () => {
    close(drawnCorrectDistribution(new Array(10).fill(0.5), 3), [1 / 8, 3 / 8, 3 / 8, 1 / 8]);
  });

  it('draws without replacement: which questions come up matters', () => {
    // Two known, two not; a paper of two. Both known in 1 of 6 papers.
    close(drawnCorrectDistribution([1, 1, 0, 0], 2), [1 / 6, 4 / 6, 1 / 6]);
    close(drawnCorrectDistribution([1, 0], 1), [0.5, 0.5]);
  });

  it('adds up to one on a full-size pool', () => {
    const probs = FEDERAL_IDS.map((_, i) => (i % 7) / 7);
    const dist = drawnCorrectDistribution(probs, 30);
    expect(dist).toHaveLength(31);
    expect(dist.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });

  it('counts exactly the pass mark as a pass', () => {
    // Two coin flips: at least one right 3 in 4, both right 1 in 4.
    expect(chanceAtLeast([0.5, 0.5], [0.5, 0.5], 1)).toBeCloseTo(0.75, 10);
    expect(chanceAtLeast([0.5, 0.5], [0.5, 0.5], 2)).toBeCloseTo(0.25, 10);
    expect(chanceAtLeast([0.5, 0.5], [0.5, 0.5], 0)).toBeCloseTo(1, 10);
  });

  it('counts the three Bundesland questions on the paper', () => {
    const half = mapFor(FEDERAL_IDS.slice(0, 150), mastered());
    const withState = {
      ...half,
      ...mapFor(
        stateQuestions('BW').map((q) => q.id),
        mastered(),
      ),
    };
    expect(readinessScore('BW', withState).passChance).toBeGreaterThan(readinessScore('BW', half).passChance + 0.05);
  });

  it('is next to nothing for a blind guesser, and near certain once everything is mastered', () => {
    expect(readinessScore('BW', {}).passChance).toBeLessThan(0.005);
    const all = mapFor(
      activeDeck('BW').map((q) => q.id),
      mastered(),
    );
    expect(readinessScore('BW', all).passChance).toBeGreaterThan(0.99);
    expect(readinessScore('BW', all).passChance).toBeLessThanOrEqual(1);
  });

  it('sits near even odds when the predicted score sits on the pass mark, and only rises with mastery', () => {
    let previous = -1;
    let nearMark: number | null = null;
    for (let n = 0; n <= FEDERAL_IDS.length; n += 10) {
      const r = readinessScore('BW', mapFor(FEDERAL_IDS.slice(0, n), mastered()));
      expect(r.passChance).toBeGreaterThanOrEqual(previous);
      previous = r.passChance;
      if (nearMark === null && r.score >= PASS_MARK - 0.5) nearMark = r.passChance;
    }
    expect(nearMark).not.toBeNull();
    expect(nearMark!).toBeGreaterThan(0.3);
    expect(nearMark!).toBeLessThan(0.7);
  });
});

describe('isPredictedToPass', () => {
  it('is the likely / very likely outlook', () => {
    expect(isPredictedToPass(0.75)).toBe(true);
    expect(isPredictedToPass(0.7499)).toBe(false);
    for (const chance of [0, 0.1, 0.4, 0.7499, 0.75, 0.9, 0.95, 1]) {
      expect(isPredictedToPass(chance)).toBe(['likely', 'veryLikely'].includes(outlookFor(chance)));
    }
  });
});

describe('outlookFor', () => {
  it('puts each chance in one of five plain steps, the threshold itself counting upward', () => {
    expect(outlookFor(0.95)).toBe('veryLikely');
    expect(outlookFor(0.9499)).toBe('likely');
    expect(outlookFor(0.75)).toBe('likely');
    expect(outlookFor(0.7499)).toBe('tossUp');
    expect(outlookFor(0.4)).toBe('tossUp');
    expect(outlookFor(0.3999)).toBe('unlikely');
    expect(outlookFor(0.1)).toBe('unlikely');
    expect(outlookFor(0.0999)).toBe('notYet');
    expect(outlookFor(0)).toBe('notYet');
  });
});
