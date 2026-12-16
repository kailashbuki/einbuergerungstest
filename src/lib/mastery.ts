// Mastery buckets, level stars and per-category strength.
//
// These are the *display* semantics of progress: the heatmap colour, the 1–3
// stars on a level tile, the category bars on the dashboard. Thresholds are
// intentionally crisp and few, so that a user can learn the rule ("get it right
// twice in a row without a hint, on different days") in one sentence.

import { CATEGORY_IDS, type CategoryId } from '@/data/categories';
import type { AnswerRecord, MasteryBucket, Question, QuestionId, QuestionProgress } from '@/types';
import type { ProgressMap } from './progressModel';
import { answerOutcome } from './scheduler';

/** Two clean repetitions is the bar for ★★★ / "mastered". Enough to be real, low enough to be reachable for 310 questions. */
export const MASTERY_STREAK = 2;
/** One correct answer means "I have this, probably" — the amber-to-green step. */
export const FAMILIAR_STREAK = 1;
/** The official exam needs 17/33 ≈ 52%, but a level only counts as cleared at 70% — practice bar above the real bar. */
export const CLEAR_THRESHOLD = 0.7;

export const MASTERY_BUCKETS: readonly MasteryBucket[] = ['new', 'learning', 'familiar', 'mastered'];

/**
 * Bucket for one question, read off the clean streak `consecutiveCorrect`
 * (see `recordAnswer` for what lengthens and resets it):
 *
 * - `new`      — never answered (undefined progress, or `seen === 0`).
 * - `mastered` — `consecutiveCorrect >= 2`: right without a hint twice in a
 *   row, the second time about a day after the first.
 * - `familiar` — `consecutiveCorrect >= 1`: the last answer was clean.
 * - `learning` — seen, but the last answer was wrong or needed a hint.
 *
 * Hints are a streak rule, not a lifetime mark: a hinted answer resets the
 * streak, and two later clean answers earn mastery back. (Rows written before
 * this rule may carry a streak that included hinted answers; nothing in the
 * stored row can tell those apart, so they read by the same rule.)
 */
export function masteryOf(progress: QuestionProgress | undefined): MasteryBucket {
  if (progress === undefined || progress.seen === 0) return 'new';
  if (progress.consecutiveCorrect >= MASTERY_STREAK) return 'mastered';
  if (progress.consecutiveCorrect >= FAMILIAR_STREAK) return 'familiar';
  return 'learning';
}

export type MasteryCounts = Readonly<Record<MasteryBucket, number>>;

/** Bucket histogram over a deck (pass the 310-question active deck, not all 460). */
export function masteryCounts(deck: readonly Question[], progress: ProgressMap): MasteryCounts {
  return masteryCountsOf(deck.map((q) => q.id), progress);
}

/** {@link masteryCounts} for a list of ids, e.g. a level's or a world's questions. */
export function masteryCountsOf(questionIds: readonly QuestionId[], progress: ProgressMap): MasteryCounts {
  let bNew = 0;
  let learning = 0;
  let familiar = 0;
  let mastered = 0;
  for (const id of questionIds) {
    switch (masteryOf(progress[id])) {
      case 'new':
        bNew += 1;
        break;
      case 'learning':
        learning += 1;
        break;
      case 'familiar':
        familiar += 1;
        break;
      case 'mastered':
        mastered += 1;
        break;
    }
  }
  return { new: bNew, learning, familiar, mastered };
}

/**
 * "Currently correct": the most recent answer was clean. `consecutiveCorrect`
 * already encodes exactly that, since a wrong or hinted answer resets it to 0
 * and a same-session retry cannot raise it.
 */
function isCurrentlyCorrect(progress: QuestionProgress | undefined): boolean {
  return progress !== undefined && progress.consecutiveCorrect >= FAMILIAR_STREAK;
}

function clearedRatio(questionIds: readonly QuestionId[], progress: ProgressMap): number {
  if (questionIds.length === 0) return 0;
  let correct = 0;
  for (const id of questionIds) {
    if (isCurrentlyCorrect(progress[id])) correct += 1;
  }
  return correct / questionIds.length;
}

/** 0–100, the share of the level's questions whose last answer was clean. */
export function levelProgressPercent(questionIds: readonly QuestionId[], progress: ProgressMap): number {
  return Math.round(clearedRatio(questionIds, progress) * 100);
}

/** How many of the level's questions have never been answered, anywhere. */
export function untriedCount(questionIds: readonly QuestionId[], progress: ProgressMap): number {
  return questionIds.filter((id) => (progress[id]?.seen ?? 0) === 0).length;
}

/**
 * A level is cleared once every one of its questions has been answered at
 * least once (in the level or in any drill), and ≥70% are right. Compared on
 * the raw ratio, not the rounded percent, so 69.5% does not sneak through.
 *
 * A supplied pass record can also meet the 70%: scoring ≥70% in one run counts
 * even if the user has since got some of those questions wrong.
 */
export function isLevelCleared(
  questionIds: readonly QuestionId[],
  progress: ProgressMap,
  lastPassAnswers?: readonly AnswerRecord[],
): boolean {
  if (questionIds.length === 0) return false;
  // A question answered in the supplied pass counts as tried, even before its
  // progress row is written.
  const inPass = new Set((lastPassAnswers ?? []).map((a) => a.questionId));
  if (questionIds.some((id) => (progress[id]?.seen ?? 0) === 0 && !inPass.has(id))) return false;
  if (clearedRatio(questionIds, progress) >= CLEAR_THRESHOLD) return true;
  const pass = passStats(questionIds, lastPassAnswers);
  return pass !== null && pass.ratio >= CLEAR_THRESHOLD;
}

/**
 * Whether one answer in a session counts as right: the right option, without
 * a hint. This is the same reading `recordAnswer` gives the streak, so a
 * session's "right" and the ladder after it agree.
 */
export function isCleanAnswer(answer: Pick<AnswerRecord, 'correct' | 'hintsUsed'>): boolean {
  return answerOutcome(answer.correct, answer.hintsUsed) === 'clean';
}

/**
 * Per question in one run: right only if *every* attempt at it in that run
 * was clean, so a miss followed by a right retry ("again in 3") is a miss.
 * In first-answered order.
 */
function cleanByQuestion(answers: readonly AnswerRecord[]): Map<QuestionId, boolean> {
  const clean = new Map<QuestionId, boolean>();
  for (const answer of answers) {
    clean.set(answer.questionId, (clean.get(answer.questionId) ?? true) && isCleanAnswer(answer));
  }
  return clean;
}

export interface SessionTally {
  /** Distinct questions answered in the run. */
  readonly total: number;
  /** Of those, right every time and without a hint. */
  readonly right: number;
  /** The rest, in first-answered order — what "drill the ones you missed" should hold. */
  readonly missedIds: readonly QuestionId[];
}

/**
 * The end-of-session count, by question rather than by attempt: a 12-question
 * level with three retries is "9 of 12", not "10 of 15", and the missed list
 * is exactly the questions the ladder moves to Missed.
 */
export function sessionTally(answers: readonly AnswerRecord[]): SessionTally {
  const clean = cleanByQuestion(answers);
  const missedIds: QuestionId[] = [];
  for (const [id, ok] of clean) if (!ok) missedIds.push(id);
  return { total: clean.size, right: clean.size - missedIds.length, missedIds };
}

interface PassStats {
  readonly ratio: number;
  /** True when the pass covered every question in the level and got all of them right. */
  readonly perfect: boolean;
}

/**
 * What "one pass" means: a single `SessionResult`-shaped list of answers. Only
 * answers for questions in this level are considered; a question answered more
 * than once in that pass must have been right *every* time, so a
 * wrong-then-retry inside the same run does not count as a clean pass. Hinted
 * or copied answers are not right (see {@link isCleanAnswer}).
 */
function passStats(
  questionIds: readonly QuestionId[],
  lastPassAnswers: readonly AnswerRecord[] | undefined,
): PassStats | null {
  if (lastPassAnswers === undefined || questionIds.length === 0) return null;
  const inLevel = new Set<QuestionId>(questionIds);
  const allCorrect = cleanByQuestion(lastPassAnswers.filter((a) => inLevel.has(a.questionId)));
  if (allCorrect.size === 0) return null;
  let correct = 0;
  for (const ok of allCorrect.values()) {
    if (ok) correct += 1;
  }
  const covered = allCorrect.size === inLevel.size;
  return { ratio: correct / questionIds.length, perfect: covered && correct === inLevel.size };
}

/** Share of the level's questions one run got right (0 when it touched none of them). */
export function passRatio(questionIds: readonly QuestionId[], answers: readonly AnswerRecord[]): number {
  return passStats(questionIds, answers)?.ratio ?? 0;
}

/* ─────────────────────────── category strength ───────────────────── */

/**
 * Strength weight per bucket. `familiar` sits at 0.65 rather than 0.5 so a
 * category the user has answered correctly once reads as clearly-better-than-
 * half, matching how the bars feel next to the readiness number.
 */
export const STRENGTH_WEIGHTS: Readonly<Record<MasteryBucket, number>> = {
  new: 0,
  learning: 0.2,
  familiar: 0.65,
  mastered: 1,
};

export interface CategoryStrength {
  readonly category: CategoryId;
  /** 0–1, mean bucket weight over the category's questions in this deck. */
  readonly strength: number;
  readonly total: number;
  readonly counts: MasteryCounts;
}

/**
 * Per-category strength for the dashboard bars and the "Drill this" button,
 * **weakest first**. Categories with no questions in the deck are omitted.
 * Ties break on size (bigger categories first — more exam impact) then id, so
 * the ordering is deterministic.
 */
export function categoryStrength(
  deck: readonly Question[],
  progress: ProgressMap,
): readonly CategoryStrength[] {
  const byCategory = new Map<CategoryId, Question[]>();
  for (const q of deck) {
    const bucket = byCategory.get(q.category);
    if (bucket === undefined) byCategory.set(q.category, [q]);
    else bucket.push(q);
  }

  const rows: CategoryStrength[] = [];
  for (const category of CATEGORY_IDS) {
    const questions = byCategory.get(category);
    if (questions === undefined || questions.length === 0) continue;
    const counts = masteryCounts(questions, progress);
    const weighted =
      counts.new * STRENGTH_WEIGHTS.new +
      counts.learning * STRENGTH_WEIGHTS.learning +
      counts.familiar * STRENGTH_WEIGHTS.familiar +
      counts.mastered * STRENGTH_WEIGHTS.mastered;
    rows.push({ category, strength: weighted / questions.length, total: questions.length, counts });
  }

  rows.sort((a, b) => {
    if (a.strength !== b.strength) return a.strength - b.strength;
    if (a.total !== b.total) return b.total - a.total;
    return a.category < b.category ? -1 : a.category > b.category ? 1 : 0;
  });
  return rows;
}
