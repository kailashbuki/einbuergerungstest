// The mock exam: 33 questions, 60 minutes, real BAMF conditions.
//
// Scheduler decision: answers given here are deliberately NEVER passed to
// `useAppStore().answer()`, i.e. a mock exam never touches `progressModel`'s
// SM-2-lite schedule. A mock is a *measurement* taken under time pressure —
// a rushed guess or a lucky tap here is weaker evidence than a deliberate
// answer in Learn/Drill, and folding 33 of them into the spacing schedule in
// one afternoon would perturb `dueAt`/`ease` for a third of the active deck
// on the strength of a single stressed sitting. The signal is not thrown
// away, though: every `AnswerRecord` (chosen option, correctness, timing) is
// kept in full inside the persisted `MockResult` (see `finishMock` below),
// which is exactly what `Review.tsx` reads. If a future iteration wants mock
// answers to *also* inform scheduling, the right place is a deliberate,
// separate fold over `MockResult.answers` — not silently reusing `answer()`
// here — so the two evidence sources stay distinguishable in the data model.
//
// Distraction suppression: Layout.tsx always renders a header and a bottom
// nav with tabs to the rest of the app. Rather than edit it, the exam phase
// is portalled to `<body>` as a full-viewport panel and the app root it came
// from is made `inert` for as long as the exam is on screen (see
// `useInertAppRoot`), so neither a tap nor Tab/Shift+Tab can reach the app
// chrome underneath: the exam, and the dialogs it opens (themselves portalled
// to `<body>`), are the only reachable UI.

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { asset } from '@/config/paths';
import { activeTranslationLocale } from '@/i18n/dir';
import { loadQuestionTranslations, LOCALE_INFO } from '@/i18n/index';
import { TranslationBlock } from '@/components/ui/TranslationBlock';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { MockAttemptRow } from '@/components/MockAttemptRow';
import { LeaveConfirm } from '@/components/LeaveConfirm';
import { ExamTimer } from '@/components/ExamTimer';
import { useActiveState, useAppStore, useHydrated, useMocks, useSettings } from '@/store';
import {
  MOCK_DURATION_MS,
  buildMockPaper,
  buildMockResult,
  type MockResponse,
  type MockResponses,
} from '@/lib/mockExam';
import { STATES_BY_CODE } from '@/data/states';
import {
  OPTION_KEYS,
  type OptionKey,
  type Question,
  type QuestionId,
  type QuestionTranslations,
  type StateCode,
  type TranslationLocale,
} from '@/types';

/* ───────────────────────── in-progress persistence ───────────────────────
 * A 60-minute exam on a phone WILL be backgrounded and often reloaded (the
 * OS may reclaim a backgrounded tab entirely). `sessionStorage` — not the
 * IndexedDB-backed store, which is for durable cross-device progress — holds
 * just enough to reconstruct the in-progress attempt: the state + seed
 * (which deterministically reconstructs the exact paper via
 * `buildMockPaper`), the start time (for the timer) and the answers given so
 * far, plus the question on screen. It is deliberately NOT routed through
 * `useAppStore`: an in-progress attempt is not a fact worth syncing to
 * another device or merging, and `finishMock` — the only store write this
 * file makes — fires once, at the end, with the final result.
 */
const STORAGE_KEY = 'mockExam.inProgress.v1';

interface StoredExam {
  readonly state: StateCode;
  readonly seed: number;
  readonly startedAt: number;
  readonly responses: MockResponses;
  /** The question on screen. Optional: a snapshot saved before it existed resumes at question 1. */
  readonly index?: number;
}

/** The stored question index, if it is a usable one for a paper of `length` questions. */
export function resumeIndex(stored: Pick<StoredExam, 'index'>, length: number): number {
  const i = stored.index;
  return typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < length ? i : 0;
}

/**
 * When an exam ends. Normally now; but an exam that ran out while the tab was
 * away is only noticed on return, and it ended when its 60 minutes did, not
 * when someone came back to look.
 */
export function examFinishedAt(startedAt: number, now: number): number {
  return Math.min(now, startedAt + MOCK_DURATION_MS);
}

/**
 * Makes the app root that `anchor` sits in `inert` while `active`: the
 * top-level `<body>` child holding it (`#root` in the app). Portalled
 * siblings — the exam panel, dialogs — stay reachable.
 */
function useInertAppRoot(anchor: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let el: HTMLElement | null = anchor.current;
    while (el !== null && el.parentElement !== null && el.parentElement !== document.body) el = el.parentElement;
    if (el === null || el.parentElement !== document.body) return;
    const root = el;
    if (root.hasAttribute('inert')) return;
    root.setAttribute('inert', '');
    return () => {
      root.removeAttribute('inert');
    };
  }, [anchor, active]);
}

function loadStoredExam(): StoredExam | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as { seed?: unknown }).seed !== 'number' ||
      typeof (parsed as { startedAt?: unknown }).startedAt !== 'number' ||
      typeof (parsed as { state?: unknown }).state !== 'string'
    ) {
      return null;
    }
    return parsed as StoredExam;
  } catch {
    return null;
  }
}

function saveStoredExam(value: StoredExam): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* Private-mode storage or quota errors must not break the exam. */
  }
}

function clearStoredExam(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* best-effort */
  }
}

function generateMockId(): string {
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return `mock-${c.randomUUID()}`;
  return `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ───────────────────────────────── XP ─────────────────────────────────
 * No XP formula exists yet for any mode (Learn/Drill/Speed are still
 * unbuilt), so this is a first cut, easy to retune later: a small reward per
 * correct answer plus a completion bonus for passing, mirroring how
 * `badge.firstMock` singles out a *pass* rather than a mere attempt.
 */
const XP_PER_CORRECT = 5;
const XP_PASS_BONUS = 50;

type ResponseMap = Readonly<Record<QuestionId, MockResponse>>;

export default function MockExam() {
  const { t } = useT();
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const activeState = useActiveState();
  const settings = useSettings();
  const mocks = useMocks();

  const [phase, setPhase] = useState<'intro' | 'exam'>('intro');
  const [paper, setPaper] = useState<readonly Question[]>([]);
  const [startedAt, setStartedAt] = useState<number>(0);
  const [responses, setResponses] = useState<ResponseMap>({});
  const [index, setIndex] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [quitOpen, setQuitOpen] = useState(false);
  const [translations, setTranslations] = useState<QuestionTranslations | null>(null);

  const resumedRef = useRef(false);
  const submittingRef = useRef(false);
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  // Resume an interrupted exam exactly once, on first mount, before the intro ever paints.
  useEffect(() => {
    if (resumedRef.current) return;
    resumedRef.current = true;
    if (activeState === null) return;
    const stored = loadStoredExam();
    if (stored === null || stored.state !== activeState) return;
    const resumed = buildMockPaper(stored.state, stored.seed);
    setPaper(resumed);
    setStartedAt(stored.startedAt);
    setResponses(stored.responses as ResponseMap);
    setIndex(resumeIndex(stored, resumed.length));
    setPhase('exam');
  }, [activeState]);

  // Keep the in-progress snapshot current so a reload/kill resumes instead of restarting.
  useEffect(() => {
    if (phase !== 'exam' || activeState === null || startedAt === 0) return;
    saveStoredExam({ state: activeState, seed: startedAt, startedAt, responses, index });
  }, [phase, activeState, startedAt, responses, index]);

  const inExam = phase === 'exam' && paper.length > 0;
  useInertAppRoot(anchorRef, inExam);

  // The start button now sits in the inert app root, so focus would fall to <body>: give it
  // to the question instead, once, when the exam appears.
  useEffect(() => {
    if (inExam) headingRef.current?.focus();
  }, [inExam]);

  // Keep the current question's chip in view in the strip.
  useEffect(() => {
    const chip = stripRef.current?.querySelector<HTMLElement>('[aria-current="true"]');
    chip?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [index, inExam]);

  // Translations are opt-in and lazy: `mockTranslations` off means German only,
  // full stop, no fetch — the real exam has no translations, so the default
  // behaviour must not even request them.
  const translationLocale = settings.mockTranslations ? activeTranslationLocale(settings.translation) : null;
  useEffect(() => {
    if (translationLocale === null) {
      setTranslations(null);
      return;
    }
    let cancelled = false;
    void loadQuestionTranslations(translationLocale).then((loaded) => {
      if (!cancelled) setTranslations(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [translationLocale]);

  const currentQuestion = paper[index];
  const unansweredCount = useMemo(
    () => paper.filter((q) => responses[q.id]?.chosen === undefined || responses[q.id]?.chosen === null).length,
    [paper, responses],
  );

  const handleStart = useCallback(() => {
    if (activeState === null) return;
    const now = Date.now();
    const newPaper = buildMockPaper(activeState, now);
    setPaper(newPaper);
    setStartedAt(now);
    setResponses({});
    setIndex(0);
    setConfirmOpen(false);
    setPhase('exam');
    saveStoredExam({ state: activeState, seed: now, startedAt: now, responses: {}, index: 0 });
  }, [activeState]);

  const handleSelect = useCallback(
    (key: OptionKey) => {
      if (currentQuestion === undefined) return;
      const id = currentQuestion.id;
      setResponses((prev) => ({ ...prev, [id]: { chosen: key, answeredAt: Date.now() } }));
    },
    [currentQuestion],
  );

  // Leave without submitting: the attempt is dropped, nothing is recorded, and
  // only this exam's in-progress snapshot is cleared. Saved progress is untouched.
  const handleQuit = useCallback(() => {
    clearStoredExam();
    setQuitOpen(false);
    setConfirmOpen(false);
    setPaper([]);
    setResponses({});
    setStartedAt(0);
    setIndex(0);
    setPhase('intro');
  }, []);

  const handleSubmit = useCallback(() => {
    if (submittingRef.current || activeState === null || paper.length === 0) return;
    submittingRef.current = true;
    setConfirmOpen(false);

    const finishedAt = examFinishedAt(startedAt, Date.now());
    const id = generateMockId();
    const result = buildMockResult({ id, state: activeState, startedAt, finishedAt, paper, responses });
    const passedBefore = mocks.some((m) => m.passed);

    clearStoredExam();

    void (async () => {
      await useAppStore.getState().finishMock(result);
      await useAppStore.getState().gainXp(XP_PER_CORRECT * result.correct + (result.passed ? XP_PASS_BONUS : 0));
      if (result.passed && !passedBefore) {
        await useAppStore.getState().grantBadge('firstMock');
      }
      navigate(`/review/${id}`);
    })();
  }, [activeState, paper, startedAt, responses, mocks, navigate]);

  if (!hydrated || activeState === null) {
    return (
      <div className="p-4">
        <p className="text-fg-muted">{t('common.loading')}</p>
      </div>
    );
  }

  if (phase === 'intro') {
    const stateName = STATES_BY_CODE[activeState].name;
    const previous = [...mocks].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, 3);
    const facts = [
      t('mock.intro.format', { state: stateName }),
      t('mock.intro.time'),
      t('mock.intro.pass'),
      t('mock.intro.noFeedback'),
      t('mock.intro.germanOnly'),
    ];
    return (
      <div className="mx-auto max-w-md space-y-5 px-4 pb-4 pt-5">
        <header>
          <h1 className="text-[34px] font-bold leading-tight text-fg">{t('mock.title')}</h1>
          <p className="text-[15px] text-fg-muted">{t('mock.intro.title')}</p>
        </header>
        <ul className="divide-y divide-line rounded-xl bg-surface-raised px-4 text-[15px] text-fg">
          {facts.map((fact) => (
            <li key={fact} className="py-3">
              {fact}
            </li>
          ))}
        </ul>
        <Button variant="primary" className="min-h-[50px] w-full font-semibold" onClick={handleStart}>
          {t('mock.start')}
        </Button>
        {previous.length > 0 ? (
          <section aria-labelledby="mock-previous">
            <h2
              id="mock-previous"
              className="px-4 pb-1.5 text-[13px] font-medium uppercase tracking-wide text-fg-muted"
            >
              {t('mock.intro.recent')}
            </h2>
            <ul className="divide-y divide-line rounded-xl bg-surface-raised px-4">
              {previous.map((m) => (
                <MockAttemptRow key={m.id} mock={m} state={activeState} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    );
  }

  if (currentQuestion === undefined) {
    return (
      <div className="p-4">
        <p className="text-fg-muted">{t('common.loading')}</p>
      </div>
    );
  }

  const translation = translationLocale !== null ? translations?.[currentQuestion.id] : undefined;
  const selected = responses[currentQuestion.id]?.chosen ?? null;
  const isLast = index === paper.length - 1;

  // Portalled out of the app root (made inert above), so focus cannot wander into the chrome.
  // One scroll container: at 200% zoom or on a short screen everything reflows and scrolls;
  // the top bar only sticks when there is height to spare for it.
  const exam = (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-surface text-fg"
      data-testid="mock-exam"
    >
      <h1 className="sr-only">{t('mock.title')}</h1>

      {/* Top bar: leave and submit at either end of one row, the timer between them, then the
          question strip. Leave is muted and at the start, Submit in the accent at the end, so
          the two never read as one action; each asks for confirmation anyway. */}
      <div className="top-0 z-10 shrink-0 border-b border-line bg-surface [@media(min-height:560px)]:sticky">
        <div className="mx-auto flex w-full max-w-[640px] items-center justify-between gap-3 px-4 pt-2">
          <Button variant="ghost" tone="muted" flush onClick={() => setQuitOpen(true)}>
            {t('mock.quit')}
          </Button>
          <ExamTimer startedAt={startedAt} durationMs={MOCK_DURATION_MS} onExpire={handleSubmit} />
          <Button variant="ghost" tone="accent" flush className="font-semibold" onClick={() => setConfirmOpen(true)}>
            {t('mock.submitExam')}
          </Button>
        </div>

        {/* Question jump strip — a plain group of buttons, not `tablist`/`tab`: those roles imply
            arrow-key roving-tabindex behaviour this simple strip does not implement, and a role
            that promises keyboard behaviour it doesn't deliver is worse than no role at all. */}
        <div
          ref={stripRef}
          className="mx-auto flex w-full max-w-[640px] gap-2 overflow-x-auto px-4 pb-2 pt-1"
          role="group"
          aria-label={t('mock.questionOf', { current: index + 1, total: paper.length })}
        >
          {paper.map((q, i) => {
            const answered = responses[q.id]?.chosen !== undefined && responses[q.id]?.chosen !== null;
            const isCurrent = i === index;
            return (
              <button
                key={q.id}
                type="button"
                aria-current={isCurrent ? 'true' : undefined}
                aria-label={t(answered ? 'mock.strip.answered' : 'mock.strip.unanswered', { number: i + 1 })}
                data-answered={answered ? 'true' : undefined}
                onClick={() => setIndex(i)}
                className={[
                  'inline-flex min-h-touch min-w-touch shrink-0 items-center justify-center rounded-full border-[1.5px] text-sm font-medium tabular-nums transition-colors',
                  isCurrent
                    ? 'border-accent bg-accent text-accent-fg'
                    : answered
                      ? 'border-accent bg-accent-soft font-semibold text-accent'
                      : 'border-fg-muted/80 bg-surface-raised text-fg-muted',
                ].join(' ')}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
        {/* The question, set like the drill's: meta line, then the German as a large title. */}
        <p className="text-[13px] text-fg-muted" data-testid="question-meta">
          {t('mock.questionOf', { current: index + 1, total: paper.length })}
          {unansweredCount > 0 ? ` · ${t('mock.unanswered', { count: unansweredCount })}` : ''}
        </p>
        <h2
          ref={headingRef}
          tabIndex={-1}
          lang="de"
          dir="ltr"
          className="mt-1 text-start text-[22px] font-bold leading-snug text-fg focus:outline-none"
        >
          {currentQuestion.question}
        </h2>

        {translationLocale !== null && translation !== undefined && (
          <section aria-label={t('a11y.translationBlock', { language: LOCALE_INFO[translationLocale].endonym })}>
            <TranslationBlock locale={translationLocale} className="mt-1 text-base leading-snug text-fg-muted">
              {translation.question}
            </TranslationBlock>
          </section>
        )}

        {currentQuestion.image !== undefined && (
          <img
            src={asset(currentQuestion.image)}
            alt={t('q.imageAlt', { number: currentQuestion.number })}
            className="mx-auto mt-3 max-h-64 w-full rounded-xl border border-line object-contain"
          />
        )}

        {/* The drill's answer rows: A–D circles, accent-soft when chosen. No correctness feedback:
            selection is the only state a row carries here — never a right/wrong colour, ever. */}
        <ul className="mt-4 divide-y divide-fg-muted/30 overflow-hidden rounded-xl border border-fg-muted/50 bg-surface-raised">
          {OPTION_KEYS.map((key) => (
            <li key={key}>
              <MockOption
                optionKey={key}
                text={currentQuestion.options[key]}
                translated={translationLocale !== null ? (translation?.options[key] ?? null) : null}
                translationLocale={translationLocale}
                selected={selected === key}
                onSelect={handleSelect}
              />
            </li>
          ))}
        </ul>

        <div className="mt-auto flex gap-2 pt-4">
          <Button
            variant="secondary"
            className="min-h-[50px] flex-1"
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            disabled={index === 0}
          >
            {t('nav.back')}
          </Button>
          {isLast ? (
            <Button
              variant="primary"
              className="min-h-[50px] flex-1 font-semibold"
              onClick={() => setConfirmOpen(true)}
            >
              {t('mock.submitExam')}
            </Button>
          ) : (
            <Button
              variant="primary"
              className="min-h-[50px] flex-1 font-semibold"
              onClick={() => setIndex((i) => Math.min(paper.length - 1, i + 1))}
            >
              {t('q.next')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Marks where the exam came from, so the app root around it can be made inert. */}
      <span ref={anchorRef} hidden />
      {createPortal(exam, document.body)}

      {/* The exam is saved as it goes and resumes on return, so leaving loses
          nothing, but the clock is wall time and keeps running: say so. */}
      <LeaveConfirm
        shouldBlock={() => !submittingRef.current}
        title={t('mock.leave.title')}
        message={t('mock.leave.body')}
        leaveLabel={t('session.leave')}
        stayLabel={t('mock.leave.stay')}
      />

      {quitOpen && (
        <ConfirmDialog
          title={t('mock.quit.title')}
          message={t('mock.quit.body')}
          confirmLabel={t('mock.quit.confirm')}
          cancelLabel={t('mock.leave.stay')}
          onConfirm={handleQuit}
          onCancel={() => setQuitOpen(false)}
          tone="danger"
          testId="mock-quit"
        />
      )}

      {confirmOpen && (
        <ConfirmDialog
          label={t('mock.submitExam')}
          message={t('mock.submit.confirm', { count: unansweredCount })}
          confirmLabel={t('mock.submitExam')}
          cancelLabel={t('common.cancel')}
          onConfirm={handleSubmit}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
    </>
  );
}

interface MockOptionProps {
  readonly optionKey: OptionKey;
  readonly text: string;
  readonly translated: string | null;
  readonly translationLocale: TranslationLocale | null;
  readonly selected: boolean;
  readonly onSelect: (key: OptionKey) => void;
}

/**
 * One answer row, drawn like the drill's `AnswerButton` (letter circle, accent-soft when
 * chosen) but with only the two states an exam has, and a toggle's `aria-pressed`. Its name
 * is "Option A" followed by the answer itself; the German is marked as German.
 */
function MockOption({ optionKey, text, translated, translationLocale, selected, onSelect }: MockOptionProps) {
  const { t } = useT();
  const letter = optionKey.toUpperCase();
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-option={optionKey}
      onClick={() => onSelect(optionKey)}
      className={[
        'flex min-h-touch w-full items-start gap-3 px-4 py-3 text-start text-base leading-snug text-fg transition-colors',
        selected
          ? 'bg-accent-soft shadow-[inset_0_0_0_2px_rgb(var(--color-accent))]'
          : 'bg-surface-raised hover:bg-surface active:bg-surface',
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          'mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-[1.5px] text-xs font-semibold',
          selected ? 'border-accent bg-accent text-accent-fg' : 'border-fg-muted/80 text-fg-muted',
        ].join(' ')}
      >
        {letter}
      </span>
      <span className="sr-only">{t('q.optionLabel', { letter })}</span>{' '}
      <span className="min-w-0 flex-1">
        <span lang="de" dir="ltr" className="block text-start">
          {text}
        </span>
        {translated !== null && translationLocale !== null ? (
          <TranslationBlock locale={translationLocale} className="mt-0.5 text-sm text-fg-muted">
            {translated}
          </TranslationBlock>
        ) : null}
      </span>
    </button>
  );
}
