// The home screen, as grouped lists under a large "Today" title. The top
// answers "am I ready?" and "what do I do now?", and everything below is
// ordered by how directly it helps with the second.
//
//   1. Readiness: predicted score as a ring, would it pass, sessions to go.
//   2. The one action, as a full-width button.
//   3. Your questions: one row per ladder step, across the whole deck.
//   4. Streak.
//   5. Mock exams.
//
// Practising one world or a weak-spot set is Learn's job, not this screen's.
//
// Everything on this screen is derived, read-only state. The dashboard never
// writes to the store or to IndexedDB; the only side effect it can cause is
// navigation. (A test pins that: rendering a stored record leaves it unchanged.)
//
// Layout at the 375px hard constraint: one column; only logical utilities
// (`ps/pe/ms/me/start/end/text-start`) so the page mirrors under `dir="rtl"`;
// the one SVG chart is the mock trend, and its values are also listed as text.

import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { MockPoint } from '@/components/charts/MockTrendChart';
import { MasteryOverview, ReadinessCard, StreakStrip, practisedDays } from '@/components/charts';
import { worldOfLevel } from '@/lib/curriculum';
import { MockAttemptRow } from '@/components/MockAttemptRow';
import { ActionButton, minutesFor, reviewActionProps } from '@/components/PrimaryAction';
import { STATES_BY_CODE } from '@/data/states';
import { useT } from '@/i18n/useT';
import { levelName, worldName } from '@/i18n/curriculumNames';
import { PageColumn, PageTitle } from '@/components/ui/Page';
import { activeDeck } from '@/lib/deck';
import { masteryCounts } from '@/lib/mastery';
import { MOCK_DURATION_MS, MOCK_TOTAL_QUESTIONS } from '@/lib/mockExam';
import { levelProgress, nextAction, type NextAction } from '@/lib/nextStep';
import {
  estimatedSessionsToReady,
  isPredictedToPass,
  OUT_OF,
  outlookFor,
  PASS_MARK,
  readinessScore,
} from '@/lib/readiness';
import { dueForReview } from '@/lib/scheduler';
import { allLevels } from '@/lib/curriculum';
import { useActiveState, useHydrated, useMocks, usePracticeDays, useProgress, useSessions } from '@/store';
import type { MockResult, Question, StateCode } from '@/types';

/** How many past mock attempts to list before "All N attempts". */
const MOCK_PREVIEW = 3;
const MOCK_CHART_HEIGHT = 120;
/** A single attempt is a stat, not a chart — one point is not a trend. */
const MIN_POINTS_FOR_TREND = 2;
/* ───────────────────────────── small pieces ───────────────────────────── */

/** A grouped list: the title sits above the white block, as in iOS settings. */
function Group({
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
    <section aria-labelledby={id}>
      <div className="flex min-h-[36px] items-end justify-between gap-3 px-4 pb-1.5">
        <h2 id={id} className="text-[13px] font-medium uppercase tracking-wide text-fg-muted">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** The large title and the line under it, shared by every state of the page. */
function DashTitle({
  title,
  subtitle,
  outlook,
}: {
  readonly title: string;
  readonly subtitle?: ReactNode;
  readonly outlook?: string;
}) {
  const { t } = useT();
  return <PageTitle brand={t('app.name')} title={title} subtitle={subtitle} titleProps={{ 'data-outlook': outlook }} />;
}

/** A quiet link for a group header, with a 44px hit area that overhangs it. */
function QuietLink({ to, children }: { readonly to: string; readonly children: ReactNode }) {
  return (
    <Link
      to={to}
      className="relative -me-2 inline-flex items-center rounded-lg px-2 text-[13px] font-medium text-accent after:absolute after:-inset-y-3 after:inset-x-0 after:content-['']"
    >
      {children}
    </Link>
  );
}

function useActionProps(action: NextAction): { to: string; label: string; detail: string } {
  const { t } = useT();
  const state = useActiveState();
  switch (action.kind) {
    case 'start':
      return {
        to: `/level/${action.level.id}`,
        label: t('dash.next.start', { name: levelName(t, action.level) }),
        detail: t('dash.next.startDetail', {
          count: action.level.questionIds.length,
          minutes: minutesFor(action.level.questionIds.length),
        }),
      };
    case 'review':
      // Shared with Learn, so the same action reads and links the same there.
      return reviewActionProps(t, action.now + action.waiting);
    case 'continue': {
      const world = state !== null ? worldOfLevel(state, action.level.id) : undefined;
      return {
        to: `/level/${action.level.id}`,
        label: t('dash.next.continue', { name: levelName(t, action.level) }),
        // Its world, so the topic has its context.
        detail: world !== undefined ? worldName(t, world) : levelName(t, action.level),
      };
    }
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

/**
 * The Recharts trend chart, loaded on demand: Recharts is most of this screen's
 * JavaScript (~100 KB gzipped), and the chart only renders once there are two
 * mock attempts to plot — which most visitors do not have yet.
 */
const MockTrendChart = lazy(() => import('@/components/charts/MockTrendChart'));

/**
 * Score per attempt, with the pass mark as a reference line. The written
 * description is rendered here, outside the lazy chart, so screen readers have
 * it from the first frame; the box keeps its height while the chart loads.
 */
function MockTrend({ points }: { readonly points: readonly MockPoint[] }) {
  const { t, formatNumber, formatList } = useT();
  const description = formatList(
    points.map(
      (p) => `${p.dateLabel}: ${t('common.of', { current: formatNumber(p.correct), total: formatNumber(OUT_OF) })}`,
    ),
  );

  return (
    <div>
      <div className="w-full text-fg-muted" style={{ height: MOCK_CHART_HEIGHT }}>
        <Suspense fallback={null}>
          <MockTrendChart points={points} height={MOCK_CHART_HEIGHT} />
        </Suspense>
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
  readonly state: StateCode;
}) {
  const { t, formatDate } = useT();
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
    <Group
      id="dash-history"
      title={t('dash.history.title')}
      aside={<QuietLink to="/mock">{t('mock.start')}</QuietLink>}
    >
      <div className="rounded-xl bg-surface-raised px-4">
        {recent.length === 0 ? (
          <p className="py-3 text-[15px] text-fg-muted">{t('dash.history.empty')}</p>
        ) : (
          <>
            {points.length >= MIN_POINTS_FOR_TREND ? (
              <div className="border-b border-line pb-2 pt-3">
                <MockTrend points={points} />
              </div>
            ) : null}
            <ul className="divide-y divide-line">
              {shown.map((m) => (
                <MockAttemptRow key={m.id} mock={m} state={state} />
              ))}
              {!showAll && recent.length > MOCK_PREVIEW ? (
                <li>
                  <button
                    type="button"
                    onClick={() => setShowAll(true)}
                    className="flex min-h-touch w-full items-center text-[15px] font-medium text-accent"
                  >
                    {t('dash.history.all', { count: recent.length })}
                  </button>
                </li>
              ) : null}
            </ul>
          </>
        )}
      </div>
    </Group>
  );
}

/* ───────────────────────────── states of the page ─────────────────────── */

function DashboardSkeleton() {
  const { t } = useT();
  return (
    <PageColumn className="space-y-4" aria-busy="true">
      <DashTitle title={t('nav.dashboard')} />
      <p className="sr-only">{t('common.loading')}</p>
      {/* Deliberately no numbers: showing a returning user "0 / 33" for one
          frame, before IndexedDB has been read, would be a real bug. The
          blocks have the shape of the groups they stand in for. */}
      <div className="h-[116px] animate-pulse rounded-xl bg-surface-raised" />
      <div className="h-[50px] animate-pulse rounded-xl bg-accent-soft" />
      <div className="h-[180px] animate-pulse rounded-xl bg-surface-raised" />
      <div className="h-[60px] animate-pulse rounded-xl bg-surface-raised" />
    </PageColumn>
  );
}

function Welcome({
  stateName,
  action,
  deckSize,
}: {
  readonly stateName: string;
  readonly action: NextAction;
  readonly deckSize: number;
}) {
  const { t, formatNumber } = useT();
  const props = useActionProps(action);
  return (
    <PageColumn className="space-y-4">
      <DashTitle title={t('dash.empty.eyebrow')} subtitle={<bdi>{stateName}</bdi>} />
      <section aria-labelledby="dash-welcome" className="rounded-xl bg-surface-raised p-4">
        <h2 id="dash-welcome" className="text-[22px] font-bold leading-snug text-fg">
          {t('dash.empty.title', { mark: formatNumber(PASS_MARK), total: formatNumber(OUT_OF) })}
        </h2>
        <p className="mt-1.5 text-[15px] text-fg-muted">
          {t('dash.empty.body', { total: formatNumber(OUT_OF), state: stateName })}
        </p>
      </section>
      <ActionButton {...props} />
      <Group id="dash-how" title={t('dash.empty.howTitle')}>
        <ol className="divide-y divide-line rounded-xl bg-surface-raised px-4">
          {[t('dash.empty.step1', { count: deckSize }), t('dash.empty.step2'), t('dash.empty.step3')].map((step, i) => (
            <li key={step} className="flex min-h-touch items-center gap-3 py-2.5 text-[15px] text-fg">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent"
              >
                {formatNumber(i + 1)}
              </span>
              <span className="min-w-0">{step}</span>
            </li>
          ))}
        </ol>
      </Group>
    </PageColumn>
  );
}

/* ───────────────────────────── the dashboard ──────────────────────────── */

export interface DashboardProps {
  /** Injectable clock, so due counts and the streak are testable. */
  readonly now?: number;
}

export default function Dashboard({ now: nowProp }: DashboardProps = {}) {
  const { t, formatNumber } = useT();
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
    const readiness = readinessScore(state, progress, now);
    const levels = levelProgress(state, progress, sessions);
    const action = nextAction({
      answered,
      dueCount: dueForReview(deck, progress, now).length,
      predictedToPass: isPredictedToPass(readiness.passChance),
      recommended: levels.recommended,
      firstLevel: allLevels(state)[0],
    });
    return {
      answered,
      readiness,
      action,
      sessionsToReady: estimatedSessionsToReady(state, progress, now),
    };
  }, [state, deck, progress, sessions, now]);

  // A mock taken in another Bundesland answered 3 different state questions, so
  // its score is not comparable. Those attempts stay in the list (labelled with
  // the state they were taken in) but never in the trend or the top card.
  const streakDays = useMemo(() => practisedDays(practiceDays, mocks), [practiceDays, mocks]);
  const ownMocks = useMemo<readonly MockResult[]>(
    () => mocks.filter((m) => m.state === state).sort((a, b) => a.finishedAt - b.finishedAt),
    [mocks, state],
  );

  const stateName = state === null ? '' : STATES_BY_CODE[state].name;

  const counts = useMemo(() => masteryCounts(deck, progress), [deck, progress]);

  const actionProps = useActionProps(derived?.action ?? { kind: 'mock' });

  if (!hydrated) return <DashboardSkeleton />;

  // `OnboardingGate` normally prevents this; never render a meaningless meter.
  if (state === null || derived === null) {
    return (
      <PageColumn className="space-y-3">
        <DashTitle title={t('nav.dashboard')} subtitle={t('dash.readiness.empty')} />
        <Link
          to="/settings"
          className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-xl bg-accent-fill px-4 py-2 text-sm font-medium text-accent-fill-fg"
        >
          {t('nav.settings')}
        </Link>
      </PageColumn>
    );
  }

  // Nothing ever practised: `readinessScore` would say 8.25/33 (a blind
  // guess), and presenting that as a prediction would be a lie. One welcome,
  // one action. Any history at all keeps the normal dashboard, though: after a
  // switch to a Bundesland whose questions were never answered, the streak and
  // the mock attempts are still the user's own.
  // (`streakDays` already counts the day of every mock attempt.)
  const hasHistory = derived.answered > 0 || sessions.length > 0 || Object.keys(streakDays).length > 0;
  if (!hasHistory) {
    return <Welcome stateName={stateName} action={derived.action} deckSize={deck.length} />;
  }

  return (
    <PageColumn className="space-y-4">
      {/* The title answers "would I pass?" in words; the card under it gives the score behind it. */}
      <DashTitle
        title={t(`dash.outlook.${outlookFor(derived.readiness.passChance)}`)}
        outlook={outlookFor(derived.readiness.passChance)}
        subtitle={
          <>
            <bdi>{stateName}</bdi> · {/* Seen = answered at least once: everything but the "not tried" step. */}
            {t('dash.seen', { count: derived.answered, total: deck.length })}
          </>
        }
      />

      <ReadinessCard
        readiness={derived.readiness}
        sessionsToReady={derived.sessionsToReady}
        lastMock={ownMocks[ownMocks.length - 1]}
      />

      <ActionButton {...actionProps} />

      <Group
        id="dash-mastery"
        title={t('dash.mastery.title', { total: formatNumber(deck.length) })}
        aside={<QuietLink to="/worlds">{t('nav.worlds')}</QuietLink>}
      >
        <MasteryOverview counts={counts} />
      </Group>

      <StreakStrip practiceDays={streakDays} today={now} />

      <MockHistory mocks={mocks} ownMocks={ownMocks} state={state} />
    </PageColumn>
  );
}
