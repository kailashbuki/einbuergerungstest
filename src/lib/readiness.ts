// Readiness: the one number on the dashboard.
//
// The real Einbürgerungstest is 33 questions — 30 federal plus 3 drawn from the
// user's Bundesland — and 17 correct is a pass. So readiness is expressed in the
// same unit the user will be graded in: "you'd score about 24 / 33".
//
// The weighting matters and is the easiest thing to get wrong: the 10 state
// questions are worth 3 points, not 10/310 of the score. Mastering all of them
// can move the number by at most 3.

import { activeDeck, federalQuestions, stateQuestions } from './deck';
import { masteryOf } from './mastery';
import type { ProgressMap } from './progressModel';
import { DAY_MS } from './scheduler';
import type { MasteryBucket, Question, QuestionProgress, StateCode } from '@/types';

/** Exam shape. */
export const OUT_OF = 33;
export const PASS_MARK = 17;
/** 30 of the 33 exam questions come from the federal pool. */
export const FEDERAL_WEIGHT = 30;
/** 3 come from the user's Bundesland. */
export const STATE_WEIGHT = 3;

/** A typical exam session is ten questions. */
export const SESSION_SIZE = 10;
/** Mastery needs two clean correct answers, so a question needs ~2 exposures. */
export const REPS_PER_MASTERY = 2;

/** Score boundary between the `borderline` and `ready` bands. Not the "ready" the app acts on — see {@link isPredictedToPass}. */
export const READY_SCORE = 21;
/** Comfortably above the pass mark — exam variance is roughly ±3 questions. */
export const SOLID_SCORE = 28;

export type ReadinessBand = 'notReady' | 'borderline' | 'ready' | 'solid';

/**
 * Expected P(correct) per bucket.
 *
 * - `new` 0.25 — four options, blind guess. This is the floor of the hero number
 *   and why a fresh account reads 8.25 / 33 rather than 0.
 * - `learning` 0.45 — seen it, got the last one wrong: better than a guess
 *   because distractors start to look wrong, but still a coin flip at best.
 * - `familiar` 0.75 — last answer correct, but either only once or with a hint.
 * - `mastered` 0.97 — two clean repetitions; we still hold back 3% for exam
 *   nerves and trick wording.
 */
export const BUCKET_PROBABILITY: Readonly<Record<MasteryBucket, number>> = {
  new: 0.25,
  learning: 0.45,
  familiar: 0.75,
  mastered: 0.97,
};

/** The bucket prior is worth this many observations, so one answer can't swing the estimate. */
export const HISTORY_PSEUDO_COUNT = 2;
/** Half bucket prior, half smoothed observed accuracy. */
export const HISTORY_WEIGHT = 0.5;
/** A question the user is confidently wrong about can go below a blind guess. */
export const MIN_PROBABILITY = 0.1;
/** Never claim certainty. */
export const MAX_PROBABILITY = 0.99;

/** Four options: what a blind guess gets right. Forgetting decays towards this, never below. */
export const GUESS_PROBABILITY = 0.25;
/** FSRS's power forgetting curve, R(t) = (1 + F·t/S)^-½, scaled so R(S) = 0.9. */
const FORGETTING_FACTOR = 19 / 81;
/** A memory is assumed to last at least this long, however short the interval the scheduler handed out. */
export const MIN_STABILITY_MS = DAY_MS;

/**
 * Share of what was known about a question that is still there `elapsedMs`
 * after the last answer, when the scheduler had set it due `intervalMs` later.
 *
 * 1 until the question is due — the scheduler's interval is its claim of how
 * long the memory lasts, so nothing decays before then. After that, the FSRS
 * power curve relative to its value at the due date: R(t)/R(S) with stability
 * S = max(interval, 1 day). A question two days overdue on a 1-day interval
 * keeps ~85% of it; a 1-day question left for a month keeps ~38%.
 */
export function retention(intervalMs: number, elapsedMs: number): number {
  const stability = Math.max(Number.isFinite(intervalMs) ? intervalMs : 0, MIN_STABILITY_MS);
  if (!(elapsedMs > stability)) return 1;
  const curve = (t: number): number => (1 + (FORGETTING_FACTOR * t) / stability) ** -0.5;
  return Math.min(1, curve(elapsedMs) / curve(stability));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * P(correct) for one question. Starts from the mastery bucket, then pulls toward
 * the observed accuracy where there is history — a question answered 3/10 is
 * weaker than its bucket suggests, and one answered 8/8 is stronger.
 *
 * With `now`, that estimate is then aged: the part above a blind guess is the
 * user's *knowledge*, k = (p − ¼)/(1 − ¼), and it fades by {@link retention}
 * once the question is overdue, p = ¼ + ¾·k·ρ. A guess stays a guess, a
 * question is never worse than a guess for having been forgotten, and one the
 * user is confidently wrong about (below ¼) is left alone. Without `now`
 * (targets, some tests) there is no ageing.
 *
 * Monotonic in the bucket for any fixed history and timing, which keeps the
 * hero number from ever going *down* when a user's mastery goes up.
 */
export function questionProbability(progress: QuestionProgress | undefined, now?: number): number {
  if (progress === undefined || progress.seen === 0) return BUCKET_PROBABILITY.new;
  const base = BUCKET_PROBABILITY[masteryOf(progress)];
  const smoothed = (progress.correct + HISTORY_PSEUDO_COUNT * base) / (progress.seen + HISTORY_PSEUDO_COUNT);
  const blended = clamp((1 - HISTORY_WEIGHT) * base + HISTORY_WEIGHT * smoothed, MIN_PROBABILITY, MAX_PROBABILITY);
  // A row without a usable answer time cannot be aged; it keeps its estimate.
  if (now === undefined || blended <= GUESS_PROBABILITY || !(progress.lastSeen > 0)) return blended;
  const interval = progress.dueAt - progress.lastSeen;
  const rho = retention(interval > 0 ? interval : MIN_STABILITY_MS, now - progress.lastSeen);
  const knowledge = (blended - GUESS_PROBABILITY) / (1 - GUESS_PROBABILITY);
  return clamp(GUESS_PROBABILITY + (1 - GUESS_PROBABILITY) * knowledge * rho, MIN_PROBABILITY, MAX_PROBABILITY);
}

/** P(correct) for a question that has just been mastered — the ceiling a drill can realistically reach. */
const MASTERED_TARGET_PROBABILITY = questionProbability({
  seen: REPS_PER_MASTERY,
  correct: REPS_PER_MASTERY,
  wrong: 0,
  consecutiveCorrect: REPS_PER_MASTERY,
  hintsUsed: 0,
  lastSeen: 1,
  ease: 2.5,
  dueAt: 2,
  flagged: false,
  note: '',
  updatedAt: 1,
});

function meanProbability(questions: readonly Question[], progress: ProgressMap, now?: number): number {
  if (questions.length === 0) return 0;
  let total = 0;
  for (const q of questions) total += questionProbability(progress[q.id], now);
  return total / questions.length;
}

/**
 * The pass chance in words. The chance itself rests on hand-set per-question
 * probabilities that nothing has calibrated against real exams, so a figure
 * like "99%" claims more precision than the model has; five plain steps do not.
 */
export type PassOutlook = 'veryLikely' | 'likely' | 'tossUp' | 'unlikely' | 'notYet';

export const OUTLOOK_THRESHOLDS: Readonly<Record<Exclude<PassOutlook, 'notYet'>, number>> = {
  veryLikely: 0.95,
  likely: 0.75,
  tossUp: 0.4,
  unlikely: 0.1,
};

/**
 * The one "ready" the app acts on: the outlook says *likely* or *very likely*
 * to pass. It is what the dashboard title says, so the "sessions to
 * exam-ready" line, the ring's colour and the suggestion to take a mock exam
 * all switch at the moment the title starts promising a pass — and Welcome's
 * "take mock exams once you're predicted to pass" means exactly this. A
 * toss-up is not a prediction to pass.
 */
export function isPredictedToPass(passChance: number): boolean {
  return passChance >= OUTLOOK_THRESHOLDS.likely;
}

export function outlookFor(passChance: number): PassOutlook {
  if (passChance >= OUTLOOK_THRESHOLDS.veryLikely) return 'veryLikely';
  if (passChance >= OUTLOOK_THRESHOLDS.likely) return 'likely';
  if (passChance >= OUTLOOK_THRESHOLDS.tossUp) return 'tossUp';
  if (passChance >= OUTLOOK_THRESHOLDS.unlikely) return 'unlikely';
  return 'notYet';
}

export function bandFor(score: number): ReadinessBand {
  if (score < PASS_MARK) return 'notReady';
  if (score < READY_SCORE) return 'borderline';
  if (score < SOLID_SCORE) return 'ready';
  return 'solid';
}

export interface Readiness {
  /** Predicted raw score, 0–33, rounded to 2dp so the "8.25 at zero progress" invariant is exact. */
  readonly score: number;
  readonly outOf: number;
  readonly passMark: number;
  readonly band: ReadinessBand;
  /** 0–30. */
  readonly federalComponent: number;
  /** 0–3. */
  readonly stateComponent: number;
  /** 0–1. Reaches 1 when every active-deck question has been answered at least twice. */
  readonly confidence: number;
  /**
   * 0–1: the chance of at least `PASS_MARK` right on a real paper, i.e. 30
   * federal and 3 state questions drawn at random, each answered right with
   * its own `questionProbability`. Rounded to 4dp.
   */
  readonly passChance: number;
}

/**
 * How many are right when `draw` of these questions are picked at random
 * (without replacement) and each is answered right with its own probability.
 * Index = number right, 0…draw.
 *
 * Exact, not sampled: `f[j][s]` sums, over every subset of `j` questions seen
 * so far, the chance that `s` of them are right. Each row of `f[draw]` adds up
 * to the number of such subsets, so dividing by the row total gives the
 * distribution for a uniformly drawn paper. 300 × 30 × 30 steps at most.
 */
export function drawnCorrectDistribution(probabilities: readonly number[], draw: number): number[] {
  const k = Math.min(draw, probabilities.length);
  const f: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(k + 1).fill(0));
  f[0]![0] = 1;
  probabilities.forEach((p, i) => {
    for (let j = Math.min(i, k - 1); j >= 0; j -= 1) {
      const row = f[j]!;
      const next = f[j + 1]!;
      for (let right = j; right >= 0; right -= 1) {
        const v = row[right]!;
        if (v === 0) continue;
        next[right + 1]! += v * p;
        next[right]! += v * (1 - p);
      }
    }
  });
  const last = f[k]!;
  const total = last.reduce((sum, v) => sum + v, 0);
  return total === 0 ? last : last.map((v) => v / total);
}

/** Chance of at least `mark` right from two independent draws. */
export function chanceAtLeast(a: readonly number[], b: readonly number[], mark: number): number {
  let chance = 0;
  a.forEach((pa, i) => {
    b.forEach((pb, j) => {
      if (i + j >= mark) chance += pa * pb;
    });
  });
  return clamp(chance, 0, 1);
}

/**
 * How much to trust the score: the share of possible "first two answers" the
 * user has actually given across the active deck. Two observations per question
 * is where the per-question estimate stops being mostly prior.
 */
function confidenceOf(deck: readonly Question[], progress: ProgressMap): number {
  if (deck.length === 0) return 0;
  let observed = 0;
  for (const q of deck) {
    const p = progress[q.id];
    if (p === undefined) continue;
    observed += Math.min(REPS_PER_MASTERY, Math.max(0, p.seen));
  }
  return clamp(observed / (deck.length * REPS_PER_MASTERY), 0, 1);
}

/** The pass chance for these per-question probabilities (federal pool, state pool). */
function passChanceOf(federal: readonly number[], state: readonly number[]): number {
  return chanceAtLeast(
    drawnCorrectDistribution(federal, FEDERAL_WEIGHT),
    drawnCorrectDistribution(state, STATE_WEIGHT),
    PASS_MARK,
  );
}

/**
 * Predicted score out of 33 for the *active* state only. Federal progress is
 * shared across states (ids are global), so switching Bundesland changes only
 * the 3-point state component.
 *
 * Pass `now` to age overdue questions (see {@link questionProbability}); the
 * dashboard always does.
 */
export function readinessScore(state: StateCode, progress: ProgressMap, now?: number): Readiness {
  const federalComponent = meanProbability(federalQuestions(), progress, now) * FEDERAL_WEIGHT;
  const stateComponent = meanProbability(stateQuestions(state), progress, now) * STATE_WEIGHT;
  const score = clamp(round2(federalComponent + stateComponent), 0, OUT_OF);
  const probabilities = (questions: readonly Question[]) =>
    questions.map((q) => questionProbability(progress[q.id], now));
  const passChance = passChanceOf(probabilities(federalQuestions()), probabilities(stateQuestions(state)));
  return {
    score,
    outOf: OUT_OF,
    passMark: PASS_MARK,
    band: bandFor(score),
    federalComponent: round2(federalComponent),
    stateComponent: round2(stateComponent),
    confidence: round2(confidenceOf(activeDeck(state), progress)),
    passChance: Math.round(passChance * 10_000) / 10_000,
  };
}

/**
 * Exam points one question is worth in expectation: the exam draws 30 of the
 * 300 federal questions and 3 of the 10 state ones, so a federal question is
 * worth 0.1 points and a state question 0.3.
 */
export function pointsPerQuestion(q: Question): number {
  if (q.scope === 'federal') {
    const pool = federalQuestions().length;
    return pool === 0 ? 0 : FEDERAL_WEIGHT / pool;
  }
  const pool = q.state === undefined ? 0 : stateQuestions(q.state).length;
  return pool === 0 ? 0 : STATE_WEIGHT / pool;
}

/**
 * Expected exam points gained by mastering this question from where it stands
 * now. Never negative: a question already above the mastered target has
 * nothing left to give, not a cost.
 */
export function questionGain(q: Question, progress: ProgressMap, now?: number): number {
  const gain = (MASTERED_TARGET_PROBABILITY - questionProbability(progress[q.id], now)) * pointsPerQuestion(q);
  return gain > 0 ? gain : 0;
}

/**
 * Expected exam points gained by mastering every question in `questions` —
 * the dashboard's "+2.6" per focus area. Duplicate ids count once, so a
 * question that is both flagged and in a category is not double-counted
 * within one area.
 */
export function pointsToGain(questions: readonly Question[], progress: ProgressMap, now?: number): number {
  const seen = new Set<string>();
  let total = 0;
  for (const q of questions) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    total += questionGain(q, progress, now);
  }
  return total;
}

/**
 * Rough number of ~10-question sessions still needed until the user is
 * {@link isPredictedToPass predicted to pass} — the moment the dashboard title
 * turns to "Likely to pass", so the two can never disagree.
 *
 * Model: "master" questions in order of points-per-question payoff (a state
 * question is worth 0.3 exam points against 0.1 for a federal one, so the
 * Heimat questions come first) until the pass chance reaches the target, then
 * assume each needs `REPS_PER_MASTERY` exposures and each session holds
 * `SESSION_SIZE` of them. The pass chance only rises as more are mastered, so
 * the fewest that reach it are found by bisection.
 *
 * `null` when the user is already predicted to pass, or when mastering
 * everything left would still not get there.
 */
export function estimatedSessionsToReady(state: StateCode, progress: ProgressMap, now?: number): number | null {
  const federal = federalQuestions();
  const stateQs = stateQuestions(state);
  if (federal.length === 0 || stateQs.length === 0) return null;

  const federalP = federal.map((q) => questionProbability(progress[q.id], now));
  const stateP = stateQs.map((q) => questionProbability(progress[q.id], now));
  if (isPredictedToPass(passChanceOf(federalP, stateP))) return null;

  const candidates: { readonly federal: boolean; readonly at: number; readonly gain: number }[] = [];
  federal.forEach((q, at) => candidates.push({ federal: true, at, gain: questionGain(q, progress, now) }));
  stateQs.forEach((q, at) => candidates.push({ federal: false, at, gain: questionGain(q, progress, now) }));
  const useful = candidates.filter((c) => c.gain > 0).sort((a, b) => b.gain - a.gain);

  const readyAfter = (count: number): boolean => {
    const f = [...federalP];
    const s = [...stateP];
    for (const c of useful.slice(0, count)) (c.federal ? f : s)[c.at] = MASTERED_TARGET_PROBABILITY;
    return isPredictedToPass(passChanceOf(f, s));
  };
  if (useful.length === 0 || !readyAfter(useful.length)) return null;

  let lo = 1;
  let hi = useful.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (readyAfter(mid)) hi = mid;
    else lo = mid + 1;
  }
  return Math.max(1, Math.ceil((lo * REPS_PER_MASTERY) / SESSION_SIZE));
}
