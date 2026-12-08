// The home screen. Its first card answers two questions in one place — "am I
// ready?" and "what do I do now?" — and everything below is ordered by how
// directly it helps with the second.
//
//   1. Readiness: predicted score, sessions to ready, last mock, one action.
//   2. Where your points are: the areas worth the most exam points.
//   3. Mastery: federal and Bundesland questions, mastered out of total.
//   4. Streak.
//   5. Mock exams.
//
// Everything on this screen is derived, read-only state. The dashboard never
// writes to the store or to IndexedDB; the only side effect it can cause is
// navigation. (A test pins that: rendering a stored record leaves it unchanged.)
//
// Layout at the 375px hard constraint: one column; only logical utilities
// (`ps/pe/ms/me/start/end/text-start`) so the page mirrors under `dir="rtl"`;
// the one SVG chart is the mock trend, and its values are also listed as text.

import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Dot, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TooltipContentProps } from 'recharts';
import { FocusList, MasteryOverview, ReadinessCard, StreakStrip, type FocusRow, type MasteryGroup } from '@/components/charts';
import { STATES_BY_CODE } from '@/data/states';
import { useT } from '@/i18n/useT';
import { activeDeck, federalQuestions, stateQuestions } from '@/lib/deck';
import { masteryCounts } from '@/lib/mastery';
import { MOCK_DURATION_MS, MOCK_TOTAL_QUESTIONS } from '@/lib/mockExam';
import { focusAreas, levelProgress, nextAction, type FocusArea, type NextAction } from '@/lib/nextStep';
import { estimatedSessionsToReady, OUT_OF, PASS_MARK, readinessScore } from '@/lib/readiness';
import { dueForReview } from '@/lib/scheduler';
import { allLevels } from '@/lib/curriculum';
import { useActiveState, useHydrated, useMocks, usePracticeDays, useProgress, useSessions } from '@/store';
import type { MockResult, Question } from '@/types';

/** How many past mock attempts to list before "All N attempts". */
const MOCK_PREVIEW = 3;
const MOCK_CHART_HEIGHT = 120;
/** A single attempt is a stat, not a chart — one point is not a trend. */
const MIN_POINTS_FOR_TREND = 2;
/** Rough pace for the time estimates on the action button. */
const SECONDS_PER_QUESTION = 30;

function minutesFor(questions: number): number {
  return Math.max(1, Math.round((questions * SECONDS_PER_QUESTION) / 60));
}

/* ───────────────────────────── small pieces ───────────────────────────── */

function Card({
  id,
  title,
  aside,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-line bg-surface-raised p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-base font-semibold text-fg">
          {title}
        </h2>
        {aside}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** A 44px quiet link for a card header or footer. */
function QuietLink({ to, children }: { readonly to: string; readonly children: ReactNode }) {
  return (
    <Link to={to} className="-me-2 inline-flex min-h-touch items-center rounded-lg px-2 text-sm font-medium text-accent">
      {children}
    </Link>
  );
}

/** The one primary action: full-width, two lines, arrow at the inline end. */
function PrimaryAction({ to, label, detail }: { readonly to: string; readonly label: string; readonly detail: string }) {
  return (
    <Link
      to={to}
      className="flex min-h-touch items-center justify-between gap-3 rounded-xl bg-accent px-4 py-3 text-accent-fg"
    >
      <span className="min-w-0">
        <span className="block text-base font-semibold">{label}</span>
        <span className="block text-xs opacity-90">{detail}</span>
      </span>
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
        focusable="false"
        className="h-5 w-5 shrink-0 rtl:-scale-x-100"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path d="M4 10h11m-4-4 4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Link>
  );
}

function useActionProps(action: NextAction): { to: string; label: string; detail: string } {
  const { t } = useT();
  switch (action.kind) {
    case 'start':
      return {
        to: `/level/${action.level.id}`,
        label: t('dash.next.start', { label: action.level.label }),
        detail: t('dash.next.startDetail', {
          count: action.level.questionIds.length,
          minutes: minutesFor(action.level.questionIds.length),
        }),
      };
    case 'review':
      return {
        to: '/drill/run?scope=due',
        label: t('dash.next.review'),
        detail:
          action.waiting > 0
            ? t('dash.next.reviewWaiting', { count: action.now, waiting: action.waiting })
            : t('dash.next.reviewDetail', { count: action.now, minutes: minutesFor(action.now) }),
      };
    case 'continue':
      return {
        to: `/level/${action.level.id}`,
        label: t('dash.next.continue', { label: action.level.label }),
        detail: action.level.name,
      };
    case 'mock':
      return {
        to: '/mock',
        label: t('dash.next.mock'),
        detail: t('dash.next.mockDetail', {
          count: MOCK_TOTAL_QUESTIONS,
          minutes: Math.round(MOCK_DURATION_MS / 60_000),
        }),
      };
  }
}

/* ───────────────────────────── mock history ───────────────────────────── */

interface MockPoint {
  readonly attempt: number;
  readonly correct: number;
  readonly dateLabel: string;
}

function MockChartTooltip({
  active,
  label,
  points,
}: {
  readonly active: boolean;
  readonly label: string | number | undefined;
  readonly points: readonly MockPoint[];
}) {
  const { t, formatNumber } = useT();
  if (!active) return null;
  const point = points.find((p) => p.attempt === Number(label));
  if (point === undefined) return null;
  return (
    <div className="rounded-lg border border-line bg-surface-raised px-2 py-1 text-xs">
      <p className="font-medium text-fg">{point.dateLabel}</p>
      <p className="tabular-nums text-fg-muted">
        {t('common.of', { current: formatNumber(point.correct), total: formatNumber(OUT_OF) })}
      </p>
    </div>
  );
}

/**
 * Score per attempt, with the pass mark as a reference line.
 *
 * RTL: Recharts renders SVG, which does not mirror. The x-axis is attempt
 * *number* and stays in ascending left-to-right order in every locale — the
 * universal convention for a plotted series. The attempt list below is the
 * table view and does mirror, so no value is only reachable from the SVG.
 */
function MockTrend({ points }: { readonly points: readonly MockPoint[] }) {
  const { t, formatNumber, formatList } = useT();
  const description = formatList(
    points.map((p) => `${p.dateLabel}: ${t('common.of', { current: formatNumber(p.correct), total: formatNumber(OUT_OF) })}`),
  );

  return (
    <div>
      <div className="w-full text-fg-muted" style={{ height: MOCK_CHART_HEIGHT }}>
        <ResponsiveContainer width="100%" height={MOCK_CHART_HEIGHT}>
          <LineChart data={[...points]} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
            <XAxis
              dataKey="attempt"
              stroke="currentColor"
              tickLine={false}
              tick={{ fill: 'currentColor', fontSize: 11 }}
              tickFormatter={(value: number) => formatNumber(value)}
            />
            <YAxis
              domain={[0, OUT_OF]}
              ticks={[0, PASS_MARK, OUT_OF]}
              width={30}
              stroke="currentColor"
              tickLine={false}
              tick={{ fill: 'currentColor', fontSize: 11 }}
              tickFormatter={(value: number) => formatNumber(value)}
            />
            {/* Solid ink hairline, never dashed: this is the one number that decides pass/fail. */}
            <ReferenceLine y={PASS_MARK} className="text-fg" stroke="currentColor" strokeWidth={1.5} />
            <Tooltip
              content={(props: TooltipContentProps) => (
                <MockChartTooltip active={props.active} label={props.label} points={points} />
              )}
            />
            <Line
              type="linear"
              dataKey="correct"
              className="text-accent"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              isAnimationActive={false}
              activeDot={<Dot r={6} className="fill-accent stroke-surface-raised" strokeWidth={2} />}
              dot={<Dot r={3.5} className="fill-accent stroke-surface-raised" strokeWidth={2} />}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="sr-only">{t('a11y.chartDescription', { description })}</p>
    </div>
  );
}

function MockHistory({
  mocks,
  ownMocks,
  state,
}: {
  readonly mocks: readonly MockResult[];
  readonly ownMocks: readonly MockResult[];
  readonly state: string;
}) {
  const { t, formatNumber, formatDate } = useT();
  const [showAll, setShowAll] = useState(false);

  const recent = useMemo(() => [...mocks].sort((a, b) => b.finishedAt - a.finishedAt), [mocks]);
  const points = useMemo<readonly MockPoint[]>(
    () =>
      ownMocks.map((m, i) => ({
        attempt: i + 1,
        correct: m.correct,
        dateLabel: formatDate(m.finishedAt, { day: 'numeric', month: 'short' }),
      })),
    [ownMocks, formatDate],
  );
  const shown = showAll ? recent : recent.slice(0, MOCK_PREVIEW);

  return (
    <Card id="dash-history" title={t('dash.history.title')} aside={<QuietLink to="/mock">{t('mock.start')}</QuietLink>}>
      {recent.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('dash.history.empty')}</p>
      ) : (
        <>
          {points.length >= MIN_POINTS_FOR_TREND ? <MockTrend points={points} /> : null}
          <ul className="mt-2 divide-y divide-line">
            {shown.map((m) => (
              <li key={m.id}>
                <Link to={`/review/${m.id}`} className="flex min-h-touch items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0">
                    <span className="block text-sm text-fg">
                      {formatDate(m.finishedAt, { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                    {/* A score from another Bundesland is not comparable, so say which one it was. */}
                    {m.state !== state ? (
                      <span className="block text-xs text-fg-muted">{STATES_BY_CODE[m.state].name}</span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-sm font-medium tabular-nums text-fg">
                      {t('common.of', { current: formatNumber(m.correct), total: formatNumber(m.total) })}
                    </span>
                    <span className={`text-xs font-medium ${m.passed ? 'text-accent' : 'text-wrong'}`}>
                      {t(m.passed ? 'mock.passed' : 'mock.failed')}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {!showAll && recent.length > MOCK_PREVIEW ? (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="mt-1 inline-flex min-h-touch items-center text-sm font-medium text-accent"
            >
              {t('dash.history.all', { count: recent.length })}
            </button>
          ) : null}
        </>
      )}
    </Card>
  );
}

/* ───────────────────────────── states of the page ─────────────────────── */

function DashboardSkeleton() {
  const { t } = useT();
  return (
    <div className="mx-auto w-full max-w-screen-sm space-y-3 p-4" aria-busy="true">
      <h1 className="sr-only">{t('dash.title')}</h1>
      <p className="sr-only">{t('common.loading')}</p>
      {/* Deliberately no numbers: showing a returning user "0 / 33" for one
          frame, before IndexedDB has been read, would be a real bug. */}
      <div className="h-72 animate-pulse rounded-2xl bg-surface-raised" />
      <div className="h-56 animate-pulse rounded-2xl bg-surface-raised" />
      <div className="h-64 animate-pulse rounded-2xl bg-surface-raised" />
    </div>
  );
}

function Welcome({ stateName, action, deckSize }: { readonly stateName: string; readonly action: NextAction; readonly deckSize: number }) {
  const { t, formatNumber } = useT();
  const props = useActionProps(action);
  return (
    <div className="mx-auto w-full max-w-screen-sm space-y-3 p-4">
      <h1 className="sr-only">{t('dash.title')}</h1>
      <section aria-labelledby="dash-welcome" className="rounded-2xl border border-line bg-surface-raised p-5">
        <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{t('dash.empty.eyebrow')}</p>
        <h2 id="dash-welcome" className="mt-1 text-2xl font-semibold text-fg">
          {t('dash.empty.title', { mark: formatNumber(PASS_MARK), total: formatNumber(OUT_OF) })}
        </h2>
        <p className="mt-2 text-sm text-fg-muted">
          {t('dash.empty.body', { total: formatNumber(OUT_OF), state: stateName })}
        </p>
        <div className="mt-4">
          <PrimaryAction {...props} />
        </div>
      </section>
      <section aria-labelledby="dash-how" className="rounded-2xl border border-line p-4">
        <h2 id="dash-how" className="text-sm font-semibold text-fg">
          {t('dash.empty.howTitle')}
        </h2>
        <ol className="mt-2 list-inside list-decimal space-y-2 text-sm text-fg-muted marker:font-medium marker:text-fg">
          <li>{t('dash.empty.step1', { count: deckSize })}</li>
          <li>{t('dash.empty.step2')}</li>
          <li>{t('dash.empty.step3')}</li>
        </ol>
      </section>
    </div>
  );
}

/* ───────────────────────────── the dashboard ──────────────────────────── */

export interface DashboardProps {
  /** Injectable clock, so due counts and the streak are testable. */
  readonly now?: number;
}

export default function Dashboard({ now: nowProp }: DashboardProps = {}) {
  const { t, formatNumber, formatPercent } = useT();
  const hydrated = useHydrated();
  const state = useActiveState();
  const progress = useProgress();
  const mocks = useMocks();
  const sessions = useSessions();
  const practiceDays = usePracticeDays();
  const now = nowProp ?? Date.now();

  const deck = useMemo<readonly Question[]>(() => (state === null ? [] : activeDeck(state)), [state]);

  const derived = useMemo(() => {
    if (state === null) return null;
    let answered = 0;
    for (const q of deck) if ((progress[q.id]?.seen ?? 0) > 0) answered += 1;
    const readiness = readinessScore(state, progress);
    const levels = levelProgress(state, progress, sessions);
    const action = nextAction({
      answered,
      dueCount: dueForReview(deck, progress, now).length,
      score: readiness.score,
      recommended: levels.recommended,
      firstLevel: allLevels(state)[0],
    });
    return {
      answered,
      readiness,
      action,
      sessionsToReady: estimatedSessionsToReady(state, progress),
      focus: focusAreas(deck, progress),
    };
  }, [state, deck, progress, sessions, now]);

  // A mock taken in another Bundesland answered 3 different state questions, so
  // its score is not comparable. Those attempts stay in the list (labelled with
  // the state they were taken in) but never in the trend or the top card.
  const ownMocks = useMemo<readonly MockResult[]>(
    () => mocks.filter((m) => m.state === state).sort((a, b) => a.finishedAt - b.finishedAt),
    [mocks, state],
  );

  const stateName = state === null ? '' : STATES_BY_CODE[state].name;

  const masteryGroups = useMemo<readonly MasteryGroup[]>(() => {
    if (state === null) return [];
    return [
      { key: 'federal', label: t('dash.mastery.federal'), counts: masteryCounts(federalQuestions(), progress) },
      {
        key: 'state',
        label: t('dash.mastery.stateGroup', { state: stateName }),
        counts: masteryCounts(stateQuestions(state), progress),
      },
    ];
  }, [state, progress, stateName, t]);

  const focusRows = useMemo<readonly FocusRow[]>(
    () =>
      (derived?.focus ?? []).map((area: FocusArea): FocusRow => {
        switch (area.kind) {
          case 'category':
            return {
              key: `category-${area.category}`,
              label: t(`category.${area.category}`),
              detail: t('dash.focus.categoryDetail', { count: area.count, percent: formatPercent(area.strength) }),
              gain: area.gain,
              to: `/drill/run?scope=category&category=${encodeURIComponent(area.category)}`,
            };
          case 'nemesis':
            return {
              key: 'nemesis',
              label: t('dash.focus.nemesis'),
              detail: t('dash.focus.nemesisDetail', { count: area.count }),
              gain: area.gain,
              to: '/drill/run?scope=nemesis',
              tag: t('dash.focus.nemesisTag'),
            };
          case 'flagged':
            return {
              key: 'flagged',
              label: t('dash.focus.flagged'),
              detail: t('dash.focus.flaggedDetail', { count: area.count }),
              gain: area.gain,
              to: '/drill/run?scope=flagged',
              tag: t('dash.focus.flaggedTag'),
            };
        }
      }),
    [derived, t, formatPercent],
  );

  const actionProps = useActionProps(derived?.action ?? { kind: 'mock' });

  if (!hydrated) return <DashboardSkeleton />;

  // `OnboardingGate` normally prevents this; never render a meaningless meter.
  if (state === null || derived === null) {
    return (
      <div className="mx-auto w-full max-w-screen-sm space-y-3 p-4">
        <h1 className="text-2xl font-semibold text-fg">{t('dash.title')}</h1>
        <p className="text-sm text-fg-muted">{t('dash.readiness.empty')}</p>
        <Link
          to="/settings"
          className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-fg"
        >
          {t('nav.settings')}
        </Link>
      </div>
    );
  }

  // Nothing answered: `readinessScore` would say 8.25/33 (a blind guess), and
  // presenting that as a prediction would be a lie. One welcome, one action.
  if (derived.answered === 0) {
    return <Welcome stateName={stateName} action={derived.action} deckSize={deck.length} />;
  }

  return (
    <div className="mx-auto w-full max-w-screen-sm space-y-3 p-4">
      {/* The header and the bottom nav already name this screen. */}
      <h1 className="sr-only">{t('dash.title')}</h1>

      <ReadinessCard
        readiness={derived.readiness}
        sessionsToReady={derived.sessionsToReady}
        lastMock={ownMocks[ownMocks.length - 1]}
        deckSize={deck.length}
        action={<PrimaryAction {...actionProps} />}
      />

      <Card id="dash-focus" title={t('dash.focus.title')} aside={<span className="shrink-0 text-xs text-fg-muted">{t('dash.focus.hint')}</span>}>
        <FocusList rows={focusRows} emptyText={t('dash.focus.empty')} />
        <div className="mt-1">
          <QuietLink to="/drill">{t('dash.focus.all')}</QuietLink>
        </div>
      </Card>

      <Card
        id="dash-mastery"
        title={t('dash.mastery.title', { total: formatNumber(deck.length) })}
        aside={<QuietLink to="/worlds">{t('nav.worlds')}</QuietLink>}
      >
        <p className="-mt-1 mb-3 text-xs tabular-nums text-fg-muted">
          {t('dash.mastery.seen', {
            count: formatNumber(derived.answered),
            total: formatNumber(deck.length),
            unseen: formatNumber(deck.length - derived.answered),
          })}
        </p>
        <MasteryOverview groups={masteryGroups} />
      </Card>

      <StreakStrip practiceDays={practiceDays} today={now} />

      <MockHistory mocks={mocks} ownMocks={ownMocks} state={state} />
    </div>
  );
}
