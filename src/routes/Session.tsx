// The study session runner: one component behind two routes.
//
//  - `/level/:levelId` — learn mode, a curated level of 10–12 questions.
//  - `/drill/run`      — drill mode, configured entirely by search params
//                        (`?scope=…&category=…&ids=…`) so a reload lands the
//                        user back in the same drill instead of a random one.
//                        The `/drill` launcher that links here is owned
//                        elsewhere; this file is only the runner.
//
// Two invariants the whole file is built around:
//
//  1. Sessions are FINITE. The queue is built once, its length is on screen from
//     the first question, and it ends. Nothing here can grow without the user
//     asking (see `fb.requeue`), and there is no infinite scroll to get lost in.
//  2. Nothing is silently lost. Quitting mid-session still writes a
//     `SessionResult` containing exactly the answers that were given — never the
//     unanswered remainder, and never nothing at all.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FlagButton } from '@/components/FlagButton';
import { QuestionCard } from '@/components/QuestionCard';
import { Button, buttonClassName } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { LeaveConfirm } from '@/components/LeaveConfirm';
import { rightBreakdown } from '@/components/LevelTile';
import { useDocumentTitle } from '@/components/useDocumentTitle';
import { useT } from '@/i18n/useT';
import { levelName, worldName } from '@/i18n/curriculumNames';
import { isCategoryId, type CategoryId } from '@/data/categories';
import { activeDeck, questionById } from '@/lib/deck';
import { allLevels, levelById, nextLevel, worldById, worldOfLevel } from '@/lib/curriculum';
import { levelProgress } from '@/lib/nextStep';
import type { StateCode } from '@/data/states';
import { CLEAR_THRESHOLD, isLevelCleared, masteryCountsOf, masteryOf, sessionTally } from '@/lib/mastery';
import { LadderBar } from '@/components/charts/LadderBar';
import type { ProgressMap } from '@/lib/progressModel';
import { DEFAULT_DRILL_SIZE, buildDrill, buildNemesis, dueForReview, seededRng } from '@/lib/scheduler';
import { useActiveState, useAppStore, useHydrated, useProgress, useSessions } from '@/store';
import { canRequeue, currentSlot, currentStreak, sessionAnswers, useSessionStore, xpFor } from '@/store/session';
import type { Level, OptionKey, Question, QuestionId, SessionResult } from '@/types';

/* ──────────────────────────── drill parameters ──────────────────────────── */

const DRILL_SCOPES = ['due', 'new', 'missed', 'nemesis', 'flagged', 'world', 'category', 'all', 'ids'] as const;
type DrillScope = (typeof DRILL_SCOPES)[number];

/**
 * Deliberately forgiving: a hand-edited, truncated or stale URL must drop the
 * user into a sensible drill, never into an error screen. Anything unrecognised
 * becomes `due`, which is the right default for every user in every state.
 */
function parseScope(raw: string | null): DrillScope {
  if (raw === null) return 'due';
  const value = raw.trim().toLowerCase();
  return (DRILL_SCOPES as readonly string[]).includes(value) ? (value as DrillScope) : 'due';
}

function parseSize(raw: string | null): number {
  if (raw === null) return DEFAULT_DRILL_SIZE;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value <= 0) return DEFAULT_DRILL_SIZE;
  // Bounded on purpose: a session has to be finishable in one sitting.
  return Math.min(60, value);
}

/**
 * The launcher sends the `CategoryId` *slug* (`history-geography`), never the
 * display label, and runs it through `encodeURIComponent`. An unrecognised value
 * is a stale or hand-edited link: it degrades to the whole deck rather than
 * throwing, because a bookmark must never white-screen the app.
 */
function parseCategory(raw: string | null): CategoryId | null {
  if (raw === null) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Malformed percent-escape — fall through with the raw value, which will
    // simply fail validation below.
  }
  return isCategoryId(decoded) ? decoded : null;
}

function parseIds(raw: string | null): readonly QuestionId[] {
  if (raw === null) return [];
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Session ids only need to be unique per device; the sync merge unions by id. */
function sessionId(): string {
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ──────────────────────────── queue builders ────────────────────────────── */

interface DrillQueueInput {
  readonly deck: readonly Question[];
  readonly progress: ProgressMap;
  readonly now: number;
  readonly scope: DrillScope;
  readonly category: CategoryId | null;
  /** The world's questions for `scope=world`, or `null` for an unknown world. */
  readonly worldIds: readonly QuestionId[] | null;
  readonly size: number;
  readonly ids: readonly QuestionId[];
}

/** Every question of a world, once. */
function worldQuestionIds(state: StateCode, worldId: string | null): readonly QuestionId[] | null {
  if (worldId === null) return null;
  const world = worldById(state, worldId);
  return world === undefined ? null : [...new Set(world.levels.flatMap((level) => level.questionIds))];
}

/**
 * Turns the search params into a concrete, finite queue.
 *
 * `nemesis` uses `buildNemesis` (only questions missed ≥3 times, worst first);
 * everything else narrows the deck to a pool and hands it to `buildDrill`, which
 * ranks weakest-first. The rng is seeded from the calendar day so "10 from your
 * weak spots" varies day to day but is stable across a reload on the same day —
 * reloading must not silently hand the user a different drill.
 */
function buildDrillQueue({
  deck: fullDeck,
  progress,
  now,
  scope,
  category,
  worldIds,
  size,
  ids,
}: DrillQueueInput): readonly Question[] {
  // A `world` narrows every scope to that world's questions, so "new questions
  // in this world" is `scope=new&world=…`. A stale or unknown world id degrades
  // to the whole deck rather than an empty screen.
  const inWorld = worldIds === null ? [] : fullDeck.filter((q) => worldIds.includes(q.id));
  const deck = inWorld.length > 0 ? inWorld : fullDeck;

  // An explicit id list (used by "drill the ones you missed") is honoured in the
  // order given and never truncated — it is already exactly what was asked for.
  if (scope === 'ids') {
    const byId = new Map(deck.map((q) => [q.id, q] as const));
    const out: Question[] = [];
    const seen = new Set<QuestionId>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      const q = byId.get(id);
      if (q === undefined) continue;
      seen.add(id);
      out.push(q);
    }
    return out;
  }

  if (scope === 'nemesis') return buildNemesis(deck, progress, size);

  let pool: readonly Question[];
  if (scope === 'flagged') {
    pool = deck.filter((q) => progress[q.id]?.flagged === true);
  } else if (scope === 'category') {
    // An unknown or missing category must not yield an empty screen.
    const filtered = category === null ? deck : deck.filter((q) => q.category === category);
    pool = filtered.length > 0 ? filtered : deck;
  } else if (scope === 'world') {
    // The world's own questions; `deck` is already narrowed to them above.
    pool = deck;
  } else if (scope === 'new') {
    // Never answered. All equally weak to `buildDrill`, so the day-seeded
    // shuffle below picks a different handful each day, stable across reloads.
    pool = deck.filter((q) => (progress[q.id]?.seen ?? 0) === 0);
  } else if (scope === 'missed') {
    // The ladder's "missed" step: answered, and wrong the last time.
    pool = deck.filter((q) => masteryOf(progress[q.id]) === 'learning');
  } else if (scope === 'due') {
    // Same definition as the launcher's count and the dashboard's next action.
    pool = dueForReview(deck, progress, now);
  } else {
    pool = deck;
  }

  const daySeed = Math.floor(now / 86_400_000);
  return buildDrill(pool, progress, now, size, seededRng(daySeed));
}

/* ────────────────────────────── the component ───────────────────────────── */

export default function Session(): ReactNode {
  const { t, formatPercent } = useT();
  const navigate = useNavigate();
  const { levelId } = useParams<{ levelId?: string }>();
  const [search] = useSearchParams();

  const hydrated = useHydrated();
  const activeState = useActiveState();
  const mode = levelId !== undefined ? 'learn' : 'drill';

  const level: Level | undefined =
    levelId !== undefined && activeState !== null ? levelById(activeState, levelId) : undefined;

  const scope = parseScope(search.get('scope'));
  const category = parseCategory(search.get('category'));
  const worldParam = search.get('world');

  // The bar's title: the level, or what the drill is drawn from.
  const title = useMemo(() => {
    if (level !== undefined && activeState !== null) {
      const world = worldOfLevel(activeState, level.id);
      return world?.heimat === true ? world.name : levelName(t, level);
    }
    switch (scope) {
      case 'due':
        return t('session.title.due');
      case 'new':
        return t('drill.set.new');
      case 'missed':
        return t('drill.set.missed');
      case 'nemesis':
        return t('drill.scope.nemesis');
      case 'flagged':
        return t('drill.scope.flagged');
      case 'world': {
        const world = activeState !== null && worldParam !== null ? worldById(activeState, worldParam) : undefined;
        return world !== undefined ? worldName(t, world) : t('drill.title');
      }
      case 'category':
        return category !== null ? t(`category.${category}`) : t('drill.title');
      case 'all':
        return t('drill.set.all');
      default:
        return t('drill.title');
    }
  }, [level, activeState, scope, worldParam, category, t]);

  // Which level each question belongs to, for the card's meta line.
  const levelNameOf = useMemo(() => {
    const map = new Map<QuestionId, string>();
    if (activeState !== null) {
      for (const l of allLevels(activeState))
        for (const id of l.questionIds) if (!map.has(id)) map.set(id, levelName(t, l));
    }
    return map;
  }, [activeState, t]);

  /* ─────────────────────────── queue construction ────────────────────────── */
  const size = parseSize(search.get('size'));
  const idsParam = search.get('ids');
  const [replay, setReplay] = useState(0);

  // One string that changes exactly when a *different* session is being asked
  // for. It deliberately excludes `progress`: the queue must not reshuffle
  // itself under the user as they answer.
  const sessionKey = [
    mode,
    levelId ?? '',
    scope,
    category ?? '',
    worldParam ?? '',
    String(size),
    idsParam ?? '',
    String(replay),
  ].join('|');

  const start = useSessionStore((s) => s.start);
  const reset = useSessionStore((s) => s.reset);
  const slots = useSessionStore((s) => s.slots);
  const index = useSessionStore((s) => s.index);
  const active = useSessionStore((s) => s.active);
  const paused = useSessionStore((s) => s.paused);
  const finished = useSessionStore((s) => s.finished);

  const startedKeyRef = useRef<string | null>(null);
  const committedRef = useRef(false);
  // One id per run, so a checkpoint taken when the page is hidden and the final
  // commit write the SAME record (upserted by id) instead of two sessions.
  const runIdRef = useRef<string>(sessionId());
  // XP already granted for this run by a checkpoint; the commit grants the rest.
  const xpGrantedRef = useRef(0);
  // How many answers the last checkpoint saved, so an unchanged run is not rewritten.
  const checkpointedRef = useRef(0);

  useEffect(() => {
    if (!hydrated || activeState === null) return;
    if (startedKeyRef.current === sessionKey) return;
    if (mode === 'learn' && level === undefined) return;

    startedKeyRef.current = sessionKey;
    committedRef.current = false;
    runIdRef.current = sessionId();
    xpGrantedRef.current = 0;
    checkpointedRef.current = 0;

    // Read the store imperatively so this effect does not re-run on every write.
    const app = useAppStore.getState();
    const now = Date.now();

    let questionIds: readonly QuestionId[];
    if (level !== undefined) {
      questionIds = level.questionIds.filter((id) => questionById(id) !== undefined);
    } else {
      questionIds = buildDrillQueue({
        deck: activeDeck(activeState),
        progress: app.progress,
        now,
        scope,
        category,
        worldIds: worldQuestionIds(activeState, worldParam),
        size,
        ids: parseIds(idsParam),
      }).map((q) => q.id);
    }

    start({
      mode,
      levelId: level?.id ?? null,
      questionIds,
      recallFirst: app.settings.recallFirst,
      now,
    });
  }, [hydrated, activeState, sessionKey, mode, level, scope, category, size, idsParam, start]);

  // Leaving the screen drops the runtime session. Nothing persisted is lost —
  // `answer()` already committed every answer as it happened.
  //
  // Clearing `startedKeyRef` here is what makes the teardown *symmetric*, and it
  // is load-bearing rather than tidy-up. The start effect above skips itself when
  // `startedKeyRef.current === sessionKey`, so if we reset the store without also
  // forgetting that we started it, a remount leaves `active === false` with the
  // ref still claiming the session is running — and the render below parks on
  // `common.loading` forever. StrictMode's deliberate mount → unmount → mount in
  // development does exactly that, so the whole learn mode was unreachable: the
  // session store got reset between the two mounts and the second mount refused
  // to rebuild it. Any genuine remount (a re-keyed route element) would do the
  // same in production.
  useEffect(
    () => () => {
      startedKeyRef.current = null;
      reset();
    },
    [reset],
  );

  /* ───────────────────────── commit on completion ───────────────────────── */

  // Records what was answered as one session. Used when the queue finishes and
  // when the user leaves part-way, so leaving keeps the same record "End
  // session" does. Guarded, so it records at most once per run.
  //
  // `final: false` is the checkpoint taken when the page is hidden or closed
  // (see below): same record, same id, but the run stays open, so finishing
  // later overwrites it with the full session and grants only the XP not yet
  // granted. Nothing is ever counted twice.
  const recordSession = useCallback(
    (final: boolean) => {
      if (committedRef.current || activeState === null) return;
      const state = useSessionStore.getState();
      const answers = sessionAnswers(state);
      // Nothing answered means there is nothing to record — an empty
      // `SessionResult` would only pollute the history and the accuracy charts.
      if (answers.length === 0) return;
      if (!final && answers.length === checkpointedRef.current) return;

      if (final) committedRef.current = true;
      checkpointedRef.current = answers.length;
      const xp = xpFor(answers) - xpGrantedRef.current;
      xpGrantedRef.current += xp;
      const result: SessionResult = {
        id: runIdRef.current,
        mode: state.mode,
        ...(state.levelId !== null ? { levelId: state.levelId } : {}),
        state: activeState,
        startedAt: state.startedAt,
        finishedAt: Date.now(),
        answers,
        correct: answers.reduce((total, a) => total + (a.correct ? 1 : 0), 0),
        total: answers.length,
      };

      const app = useAppStore.getState();
      void (async () => {
        await app.finishSession(result);
        if (xp !== 0) await app.gainXp(xp);
      })();
    },
    [activeState],
  );

  const commitSession = useCallback(() => recordSession(true), [recordSession]);

  useEffect(() => {
    if (active && finished) commitSession();
  }, [active, finished, commitSession]);

  // A reload, a closed tab or a phone locking mid-session never unmounts the
  // runner, so none of the paths above run. `pagehide` and going hidden are the
  // last moments the page reliably gets; checkpoint the run there.
  useEffect(() => {
    const checkpoint = () => recordSession(false);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') checkpoint();
    };
    window.addEventListener('pagehide', checkpoint);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', checkpoint);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [recordSession]);

  /* ──────────────────────────── interaction ─────────────────────────────── */

  const slot = slots[index];
  const question: Question | undefined = slot === undefined ? undefined : questionById(slot.questionId);

  const onAnswer = useCallback((key: OptionKey) => {
    const sessionState = useSessionStore.getState();
    const current = currentSlot(sessionState);
    // Guards a double-tap: without this the second tap would call `answer()`
    // twice and double-count the question.
    if (current === undefined || current.answered) return;
    const q = questionById(current.questionId);
    if (q === undefined) return;

    const correct = key === q.solution;
    sessionState.submit(key, correct);
    // Exactly one `answer()` per answer event. It owns the scheduler update,
    // the practice-day streak and the sync outbox. A retry ("again in 3") is
    // flagged so it cannot count as a recall.
    void useAppStore.getState().answer(q.id, { correct, hintsUsed: current.hintsUsed, retry: current.requeue });
  }, []);

  const onHint = useCallback(() => useSessionStore.getState().useHint(), []);
  const onReveal = useCallback(() => useSessionStore.getState().revealOptions(), []);
  const onNext = useCallback(() => useSessionStore.getState().advance(), []);
  const onRequeue = useCallback(() => useSessionStore.getState().requeueCurrent(), []);
  // Pausing swaps the question for a Resume button, so focus would drop to
  // <body>. Instead it follows the toggle: to Resume on pause, back to Pause on
  // resume. Only after a toggle, never on the first render.
  const pauseButtonRef = useRef<HTMLButtonElement>(null);
  const resumeButtonRef = useRef<HTMLButtonElement>(null);
  const focusAfterToggleRef = useRef(false);
  const onPauseToggle = useCallback(() => {
    const state = useSessionStore.getState();
    focusAfterToggleRef.current = true;
    if (state.paused) state.resume();
    else state.pause();
  }, []);
  useEffect(() => {
    if (!focusAfterToggleRef.current) return;
    focusAfterToggleRef.current = false;
    (paused ? resumeButtonRef : pauseButtonRef).current?.focus();
  }, [paused]);

  /* ─────────────────────────────── leaving ──────────────────────────────── */

  // "‹ Learn" in the bar goes to Learn, as it says. With answers given it asks
  // first, then records them (the same record finishing would write) on the way
  // out; with none there is nothing to lose and nothing to ask.
  const [confirmLeave, setConfirmLeave] = useState(false);
  const fallbackHref = '/worlds';

  // Set when the runner itself navigates away, so the leave guard lets it pass.
  const leavingRef = useRef(false);

  const leaveToLearn = useCallback(() => {
    setConfirmLeave(false);
    commitSession();
    leavingRef.current = true;
    navigate(fallbackHref);
  }, [commitSession, navigate, fallbackHref]);

  const onBack = useCallback(() => {
    if (sessionAnswers(useSessionStore.getState()).length === 0) leaveToLearn();
    else setConfirmLeave(true);
  }, [leaveToLearn]);

  useDocumentTitle(mode === 'learn' && level === undefined ? t('session.levelNotFound.title') : title);

  /* ───────────────────────────── rendering ─────────────────────────────── */

  if (!hydrated || activeState === null) {
    return <p className="p-6 text-center text-fg-muted">{t('common.loading')}</p>;
  }

  if (mode === 'learn' && level === undefined) {
    // A stale or hand-edited link: say so, rather than pretend it is empty.
    return (
      <Shell title={t('session.levelNotFound.title')} testId="level-not-found">
        <p className="text-[15px] text-fg-muted">{t('session.levelNotFound.desc')}</p>
        <Link to={fallbackHref} className={buttonClassName('primary', 'w-full font-semibold')}>
          {t('done.backToWorlds')}
        </Link>
      </Shell>
    );
  }

  // The session store is a module singleton, so a freshly-mounted runner can
  // briefly see the *previous* session's state. Rendering only once the store
  // holds this route's session is what stops a stale summary flashing up.
  const ready = startedKeyRef.current === sessionKey && active;

  if (!ready) {
    return <p className="p-6 text-center text-fg-muted">{t('common.loading')}</p>;
  }

  if (slots.length === 0) {
    // Each empty drill says why it is empty, and where to go instead.
    const offerEverything = scope !== 'flagged' && scope !== 'all';
    return (
      <Shell title={title} testId="drill-empty">
        <p className="text-[15px] text-fg-muted">{t(emptyMessageKey(scope))}</p>
        <Link to={fallbackHref} className={buttonClassName('primary', 'w-full font-semibold')}>
          {t('done.backToWorlds')}
        </Link>
        {offerEverything ? (
          <Link to="/drill/run?scope=all" className={buttonClassName('secondary', 'w-full')}>
            {t('learn.everything')}
          </Link>
        ) : null}
      </Shell>
    );
  }

  if (finished) {
    return (
      <Summary
        level={level}
        title={title}
        onAgain={() => {
          committedRef.current = false;
          runIdRef.current = sessionId();
          xpGrantedRef.current = 0;
          checkpointedRef.current = 0;
          setReplay((n) => n + 1);
        }}
      />
    );
  }

  if (slot === undefined || question === undefined) {
    return <p className="p-6 text-center text-fg-muted">{t('common.loading')}</p>;
  }

  const total = slots.length;
  const current = index + 1;
  const percent = Math.round((index / total) * 100);
  const sessionState = useSessionStore.getState();
  const streak = currentStreak(sessionState);
  const rightSoFar = slots.filter((s) => s.answered && s.correct).length;
  const missedSoFar = slots.filter((s) => s.answered && !s.correct).length;

  return (
    // 5.5rem ≈ the floating nav, so the card's own `mt-auto` Next row lands just
    // above it rather than behind it. The app header is hidden on this screen.
    <div className="flex min-h-[calc(100dvh-5.5rem)] flex-col gap-3 px-4 pb-2">
      {/* The only sticky part: navigation and progress, a fixed ~80px. */}
      <header
        data-testid="session-bar"
        className="sticky top-0 z-30 -mx-4 space-y-2 bg-surface px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]"
      >
        <div className="flex items-center gap-1">
          {/* Back to Learn: named by what it shows, and it goes where it says. */}
          <button
            type="button"
            onClick={onBack}
            data-testid="session-back"
            className="-ms-2 inline-flex min-h-touch shrink-0 items-center rounded-lg pe-2 text-[17px] text-accent"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
              className="h-6 w-6 rtl:-scale-x-100"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
            <span>{t('nav.worlds')}</span>
          </button>
          <h1 className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold text-fg">{title}</h1>
          {/* While paused the centred Resume below is the only resume control: two
              buttons with the same name would be ambiguous. Pause and Flag stay in
              the layout, only hidden (and so out of the tab order and the
              accessibility tree), so the title does not shift when they go. */}
          <span
            className={['flex shrink-0 items-center', paused ? 'invisible' : ''].join(' ')}
            data-testid="session-tools"
          >
            <IconTextButton ref={pauseButtonRef} label={t('session.pause')} onClick={onPauseToggle}>
              <path d="M9 6v12M15 6v12" />
            </IconTextButton>
            <FlagButton questionId={question.id} />
          </span>
        </div>

        {/* One step per question: green right, red missed, teal where you are. */}
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={t('a11y.progressBar', { percent: formatPercent(percent / 100) })}
          className="flex gap-[3px]"
          data-testid="session-steps"
        >
          {slots.map((s, at) => (
            <span
              key={at}
              data-step={s.answered ? (s.correct ? 'right' : 'missed') : at === index ? 'current' : 'todo'}
              className={[
                'h-1.5 flex-1 rounded-full',
                s.answered ? (s.correct ? 'bg-correct' : 'bg-wrong') : at === index ? 'bg-accent' : 'bg-line',
              ].join(' ')}
            />
          ))}
        </div>
        <div className="flex items-center justify-between text-[12.5px] text-fg-muted">
          <span className="tabular-nums">{t('session.of', { current, total })}</span>
          <span className="flex items-center gap-3 tabular-nums" data-testid="session-tally">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-correct" />
              {t('session.right', { count: rightSoFar })}
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-wrong" />
              {t('session.missed', { count: missedSoFar })}
            </span>
          </span>
        </div>
      </header>

      <LeaveConfirm
        // Nothing answered, nothing to lose: no question to ask either.
        shouldBlock={() => {
          const state = useSessionStore.getState();
          return !leavingRef.current && !state.finished && sessionAnswers(state).length > 0;
        }}
        title={t('session.leave.title')}
        message={t('session.leave.saved')}
        leaveLabel={t('session.leave')}
        stayLabel={t('session.quit.keepGoing')}
        onLeave={commitSession}
      />

      {/* The same question, in the same words, as leaving by the bottom nav. */}
      {confirmLeave ? (
        <ConfirmDialog
          title={t('session.leave.title')}
          message={t('session.leave.saved')}
          confirmLabel={t('session.leave')}
          cancelLabel={t('session.quit.keepGoing')}
          onConfirm={leaveToLearn}
          onCancel={() => setConfirmLeave(false)}
          testId="quit-confirm"
        />
      ) : null}

      {paused ? (
        // The question leaves the DOM while paused: a "pause" that leaves the
        // answer on screen is not a pause.
        // Where you are is already in the bar ("1 of 10"); this only says paused.
        <section className="flex flex-1 flex-col items-center justify-center gap-3 text-center" data-testid="paused">
          <p className="text-[17px] font-semibold text-fg">{t('session.paused')}</p>
          <Button ref={resumeButtonRef} onClick={onPauseToggle} className="min-w-[10rem] font-semibold">
            {t('session.resume')}
          </Button>
        </section>
      ) : (
        <QuestionCard
          // Remounting per slot resets the card's own local state (explanation
          // open, translation open) — a requeued question must start clean.
          key={`slot-${index}`}
          question={question}
          hintsUsed={slot.hintsUsed}
          onHint={onHint}
          optionsRevealed={slot.optionsRevealed}
          onReveal={onReveal}
          chosen={slot.chosen}
          answered={slot.answered}
          onAnswer={onAnswer}
          streak={streak}
          onNext={onNext}
          nextLabel={current >= total ? t('q.finish') : t('q.next')}
          onSkip={onNext}
          requeueState={
            // A retry missed again is not coming back a third time.
            slot.answered && !slot.correct && !slot.requeue
              ? canRequeue(sessionState, slot.questionId)
                ? 'offer'
                : 'done'
              : 'unavailable'
          }
          onRequeue={onRequeue}
          topic={levelNameOf.get(question.id)}
          flagInHeader
        />
      )}
    </div>
  );
}

/* ──────────────────────────────── chrome ────────────────────────────────── */

/** A 44px icon button whose name is spoken, not shown. */
function IconTextButton({
  ref,
  label,
  onClick,
  children,
}: {
  readonly ref?: Ref<HTMLButtonElement>;
  readonly label: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={label}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-surface-raised"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </svg>
    </button>
  );
}

/** Why a drill has nothing in it, per scope. */
function emptyMessageKey(scope: DrillScope): string {
  switch (scope) {
    case 'due':
    case 'new':
    case 'missed':
    case 'nemesis':
    case 'flagged':
    case 'ids':
      return `session.empty.${scope}`;
    default:
      return 'session.empty.other';
  }
}

/** A screen with no question on it: a large title, a line of text, the way on. */
function Shell({
  title,
  testId,
  children,
}: {
  readonly title: string;
  readonly testId?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className="flex flex-col gap-3 px-4 pt-6" data-testid={testId}>
      <h1 className="text-[34px] font-bold leading-tight text-fg">{title}</h1>
      {children}
    </div>
  );
}

/* ──────────────────────────────── summary ───────────────────────────────── */

interface SummaryProps {
  readonly level: Level | undefined;
  /** The level's or drill's name, as in the session bar. */
  readonly title: string;
  readonly onAgain: () => void;
}

/**
 * The end of a session: what happened, what it earned, and exactly one obvious
 * next step. Recomputed from live progress plus this run's answers, so the ladder
 * and the "cleared" verdict match what the world map will show a second later.
 */
function Summary({ level, title, onAgain }: SummaryProps): ReactNode {
  const { t, formatPercent } = useT();
  const progress = useProgress();
  const sessions = useSessions();
  const activeState = useActiveState();
  const state = useSessionStore();

  // The counts, each from one named place, so a change to what counts as
  // "missed" or "cleared" lands here and nowhere in the markup below.
  const answers = sessionAnswers(state);
  // By question, not by attempt, and only clean answers are right: a miss put
  // right on its retry, a hinted answer or one copied after "Show the answer"
  // is missed — exactly what the ladder below moves to Missed.
  const { right: correctAnswers, total: answeredCount, missedIds } = sessionTally(answers);
  const accuracy = answeredCount === 0 ? 0 : correctAnswers / answeredCount;
  const xpEarned = xpFor(answers);
  const perfect = answeredCount > 0 && correctAnswers === answeredCount;

  const levelCounts = level !== undefined ? masteryCountsOf(level.questionIds, progress) : null;
  const cleared =
    level !== undefined ? isLevelCleared(level.questionIds, progress, answers) : accuracy >= CLEAR_THRESHOLD;

  // "Next level" follows the map's recommendation (the first uncleared level
  // after the furthest cleared one). This session may not be in `sessions` yet,
  // so a recommendation of the level just cleared falls back to the next one.
  const recommended =
    level !== undefined && activeState !== null
      ? levelProgress(activeState, progress, sessions).recommended
      : undefined;
  const upcoming =
    level === undefined || activeState === null
      ? undefined
      : recommended !== undefined && recommended.id !== level.id
        ? recommended
        : nextLevel(activeState, level.id);

  const drillMissedHref = `/drill/run?scope=ids&ids=${missedIds.join(',')}`;
  const drillMissedLabel = t('done.drillMistakes', { count: missedIds.length });

  // Exactly one primary action. A cleared level moves on; a level not cleared
  // yet goes after what was missed (or again, if nothing was); a drill goes
  // after what was missed, or back to Learn.
  type Action = 'next' | 'drillMissed' | 'again' | 'learn';
  const primary: Action =
    level !== undefined
      ? cleared && upcoming !== undefined
        ? 'next'
        : missedIds.length > 0
          ? 'drillMissed'
          : cleared
            ? 'learn'
            : 'again'
      : missedIds.length > 0
        ? 'drillMissed'
        : 'learn';
  // Then the rest, most useful first: moving on once cleared, practising otherwise.
  const order: readonly Action[] = cleared ? ['next', 'drillMissed', 'again'] : ['drillMissed', 'again', 'next'];
  const secondary: Action[] = order.filter(
    (action) =>
      action !== primary &&
      (action !== 'next' || upcoming !== undefined) &&
      (action !== 'drillMissed' || missedIds.length > 0),
  );

  const renderAction = (action: Action, variant: 'primary' | 'secondary'): ReactNode => {
    const cls = buttonClassName(variant, ['w-full', variant === 'primary' ? 'font-semibold' : ''].join(' '));
    switch (action) {
      case 'next':
        return (
          <Link key={action} to={`/level/${upcoming!.id}`} className={cls} data-action="next">
            {t('done.nextLevel')}
          </Link>
        );
      case 'drillMissed':
        return (
          <Link key={action} to={drillMissedHref} className={cls} data-action="drillMissed">
            {drillMissedLabel}
          </Link>
        );
      case 'again':
        return (
          <Button
            key={action}
            variant={variant}
            onClick={onAgain}
            className={['w-full', variant === 'primary' ? 'font-semibold' : ''].join(' ')}
            data-action="again"
          >
            {t('done.again')}
          </Button>
        );
      case 'learn':
        return (
          <Link key={action} to="/worlds" className={cls} data-action="learn">
            {t('done.backToWorlds')}
          </Link>
        );
    }
  };

  return (
    <div className="flex flex-col gap-5 px-4 pb-6 pt-6 md:mx-auto md:w-full md:max-w-xl" data-testid="summary">
      <header>
        <h1 className="text-[34px] font-bold leading-tight text-fg">{t('done.title')}</h1>
        <p className="mt-0.5 text-[15px] text-fg-muted">{title}</p>
      </header>

      {/* aria-live so the result is announced when it replaces the question. */}
      <section aria-live="polite" className="space-y-3 rounded-xl bg-surface-raised p-4" data-testid="summary-card">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[22px] font-semibold tabular-nums text-fg" data-testid="summary-score">
            {t('done.score', { correct: correctAnswers, total: answeredCount })}
          </p>
          <p className="shrink-0 text-[15px] font-semibold text-accent">{t('done.xpEarned', { count: xpEarned })}</p>
        </div>

        {level !== undefined && levelCounts !== null ? (
          <div className="space-y-1.5">
            <LadderBar counts={levelCounts} tick={CLEAR_THRESHOLD} size="sm" />
            <p className="text-sm tabular-nums text-fg" data-testid="summary-right">
              {rightBreakdown(t, levelCounts, level.questionIds.length)}
            </p>
          </div>
        ) : (
          // A drill has no ladder; its accuracy is the one figure, said once.
          <p className="text-[15px] tabular-nums text-fg-muted" data-testid="summary-accuracy">
            {t('done.accuracy', { percent: formatPercent(accuracy) })}
          </p>
        )}

        {perfect ? (
          <p className="text-[15px] font-medium text-correct">{t('done.perfect')}</p>
        ) : level !== undefined ? (
          <p className={['text-[15px]', cleared ? 'font-medium text-correct' : 'text-fg-muted'].join(' ')}>
            {cleared ? t('done.cleared') : t('done.notCleared', { percent: formatPercent(CLEAR_THRESHOLD) })}
          </p>
        ) : null}
      </section>

      <nav aria-label={t('done.next')} className="flex flex-col gap-2">
        {renderAction(primary, 'primary')}
        {secondary.map((action) => renderAction(action, 'secondary'))}
        {primary !== 'learn' ? (
          <Link to="/worlds" className={buttonClassName('ghost', 'w-full text-fg-muted')} data-action="learn">
            {t('done.backToWorlds')}
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
