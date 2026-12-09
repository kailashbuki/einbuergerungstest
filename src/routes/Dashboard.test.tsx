// jsdom has no IndexedDB; this installs an in-memory implementation on
// globalThis and must come before anything that opens the database.
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Dashboard from './Dashboard';
import { I18nProvider } from '@/i18n/useT';
import {
  addXp,
  appendMock,
  closeDb,
  dayKey,
  deleteDb,
  loadProgressDoc,
  markPracticeDay,
  putQuestionProgressBulk,
  saveSettings,
} from '@/lib/db';
import { federalQuestions, stateQuestions } from '@/lib/deck';
import { allLevels } from '@/lib/curriculum';
import { estimatedSessionsToReady, PASS_MARK, READY_SCORE, readinessScore } from '@/lib/readiness';
import { DEFAULT_DRILL_SIZE, NEMESIS_WRONG_THRESHOLD } from '@/lib/scheduler';
import { useAppStore } from '@/store';
import type { ProgressMap } from '@/lib/progressModel';
import type { MockResult, QuestionProgress, StateCode } from '@/types';

/* ── Recharts needs a measurable box; jsdom gives it 0×0 and ResponsiveContainer
      then renders nothing. Stub both the rect and ResizeObserver so `observe()`
      hands back a fixed size synchronously. ────────────────────────────────── */

const BOX = { width: 320, height: 168 };

class TestResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(target: Element): void {
    const entry = {
      target,
      contentRect: { ...BOX, top: 0, left: 0, right: BOX.width, bottom: BOX.height, x: 0, y: 0, toJSON: () => ({}) },
    };
    this.callback([entry as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve(): void {}
  disconnect(): void {}
}

const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  globalThis.ResizeObserver = TestResizeObserver as unknown as typeof ResizeObserver;
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect(this: HTMLElement): DOMRect {
    return {
      ...BOX,
      top: 0,
      left: 0,
      right: BOX.width,
      bottom: BOX.height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
  };
});

afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
});

/* ── store reset, copied from src/store/index.test.ts ─────────────────────── */

async function freshStore(): Promise<void> {
  await closeDb();
  await deleteDb();
  useAppStore.setState({
    hydrated: false,
    settings: {
      state: null,
      uiLocale: 'en',
      translation: 'off',
      alwaysShowTranslation: false,
      mockTranslations: false,
      recallFirst: true,
      tts: true,
      ttsAutoplay: false,
      theme: 'system',
      onboarded: false,
      updatedAt: 0,
    },
    progress: {},
    sessions: [],
    mocks: [],
    practiceDays: {},
    badges: {},
    xp: 0,
  });
  await useAppStore.getState().hydrate();
}

beforeEach(async () => {
  await freshStore();
});

const STATE: StateCode = 'BW';
const NOW = new Date(2026, 8, 24, 12, 0, 0).getTime();
const DAY = 86_400_000;
const EN = 'en-US';

function progressEntry(over: Partial<QuestionProgress>): QuestionProgress {
  return {
    seen: 0,
    correct: 0,
    wrong: 0,
    consecutiveCorrect: 0,
    hintsUsed: 0,
    lastSeen: 0,
    ease: 2.5,
    dueAt: 0,
    flagged: false,
    note: '',
    updatedAt: NOW,
    ...over,
  };
}

/**
 * A plausible mid-study record: 40 mastered federal questions, 10 stuck in
 * `learning` (three of them past the nemesis threshold), two flagged, and every
 * state question mastered.
 */
function seededProgress(): ProgressMap {
  const out: Record<string, QuestionProgress> = {};
  const federal = federalQuestions();
  for (const q of federal.slice(0, 40)) {
    out[q.id] = progressEntry({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: NOW });
  }
  federal.slice(40, 50).forEach((q, i) => {
    out[q.id] = progressEntry({
      seen: 4,
      correct: 1,
      wrong: i < 3 ? NEMESIS_WRONG_THRESHOLD + 1 : 1,
      consecutiveCorrect: 0,
      lastSeen: NOW,
      flagged: i < 2,
    });
  });
  for (const q of stateQuestions(STATE)) {
    out[q.id] = progressEntry({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: NOW });
  }
  return out;
}

function mock(id: string, correct: number, at: number, state: StateCode = STATE): MockResult {
  return {
    id,
    state,
    startedAt: at - 600_000,
    finishedAt: at,
    durationMs: 600_000,
    answers: [],
    correct,
    total: 33,
    passed: correct >= PASS_MARK,
  };
}

async function selectState(): Promise<void> {
  await useAppStore.getState().patchSettings({ state: STATE, onboarded: true });
}

function renderDashboard(now: number = NOW) {
  return render(
    <I18nProvider initialLocale="en">
      <MemoryRouter>
        <Dashboard now={now} />
      </MemoryRouter>
    </I18nProvider>,
  );
}

/** Every progress row pushed into the future, so nothing is due for review. */
function notDue(progress: ProgressMap): ProgressMap {
  return Object.fromEntries(Object.entries(progress).map(([id, p]) => [id, { ...p, dueAt: NOW + DAY }]));
}

describe('Dashboard before hydration', () => {
  it('shows a skeleton, never a readiness number', async () => {
    await selectState();
    useAppStore.setState({ progress: seededProgress() });
    // Simulate the window between mount and the IndexedDB read completing.
    useAppStore.setState({ hydrated: false });

    const { container } = renderDashboard();

    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText('Predicted score')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
    // No number of any kind: "0 / 33" for one frame would be a real bug.
    expect(container.textContent).not.toMatch(/\d/);
  });
});

describe('Dashboard with zero progress', () => {
  beforeEach(async () => {
    await selectState();
  });

  it('shows one welcome instead of a wall of zeros or a fake 8.25 / 33', () => {
    const { container } = renderDashboard();

    expect(screen.getByText('Let’s get you to 17 of 33.')).toBeInTheDocument();
    // `readinessScore` returns 8.25/33 at zero progress; that must not surface.
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(container.textContent).not.toMatch(/NaN|Infinity|8\.25/);
    // None of the data sections render for a user with no data.
    expect(screen.queryByText('Where your points are')).toBeNull();
    expect(screen.queryByText('Mock exam history')).toBeNull();
  });

  it('gives exactly one next action: the first level', () => {
    renderDashboard();
    const first = allLevels(STATE)[0]!;
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', `/level/${first.id}`);
    expect(links[0]).toHaveTextContent(`Start level ${first.label}`);
  });
});

describe('Dashboard with seeded progress', () => {
  const progress = seededProgress();

  beforeEach(async () => {
    await selectState();
    useAppStore.setState({
      progress,
      xp: 420,
      practiceDays: { [dayKey(NOW)]: true, [dayKey(NOW - DAY)]: true },
      mocks: [
        mock('m1', 14, NOW - 5 * DAY),
        mock('m2', 26, NOW - 2 * DAY),
        mock('m3', 20, NOW - DAY, 'BY'),
        mock('m4', 18, NOW - 4 * DAY),
      ],
    });
  });

  it('shows the readiness figure the engine computes from the same progress', () => {
    const expected = readinessScore(STATE, progress);
    renderDashboard();

    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', String(expected.score));
    expect(bar).toHaveAttribute('aria-valuemax', String(expected.outOf));
    const scoreText = new Intl.NumberFormat(EN, { maximumFractionDigits: 1 }).format(expected.score);
    expect(screen.getByText(scoreText)).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(`Pass mark: ${expected.passMark}`)).length).toBeGreaterThanOrEqual(1);
  });

  it('estimates the remaining work from the engine, not from a guess', () => {
    const sessions = estimatedSessionsToReady(STATE, progress);
    renderDashboard();
    expect(sessions).not.toBeNull();
    expect(screen.getByText(`about ${sessions} sessions`)).toBeInTheDocument();
  });

  it('shows the latest mock from this Bundesland next to the prediction, not a later one from elsewhere', () => {
    renderDashboard();
    const card = screen.getByRole('region', { name: 'Predicted score' });
    // m3 (Bayern) is newer, but m2 is the latest comparable attempt.
    expect(within(card).getByText('26 of 33')).toBeInTheDocument();
    expect(within(card).queryByText('20 of 33')).toBeNull();
  });

  it('offers one drill of due reviews first, with the backlog stated', () => {
    // Every seeded row has dueAt 0, so all 60 answered questions are due.
    renderDashboard();
    const action = screen.getByRole('link', { name: /Review due questions/ });
    expect(action).toHaveAttribute('href', '/drill/run?scope=due');
    expect(action).toHaveTextContent(`${DEFAULT_DRILL_SIZE} now · ${60 - DEFAULT_DRILL_SIZE} more waiting after this`);
  });

  it('continues with the recommended level when nothing is due', () => {
    useAppStore.setState({ progress: notDue(progress) });
    renderDashboard();
    const action = screen.getByRole('link', { name: /^Continue: level/ });
    expect(action.getAttribute('href')).toMatch(/^\/level\//);
    expect(screen.queryByRole('link', { name: /Review due questions/ })).toBeNull();
  });

  it('suggests a mock exam once the prediction reaches the ready score and nothing is due', () => {
    const all = Object.fromEntries(
      [...federalQuestions(), ...stateQuestions(STATE)].map((q) => [
        q.id,
        progressEntry({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: NOW, dueAt: NOW + DAY }),
      ]),
    );
    expect(readinessScore(STATE, all).score).toBeGreaterThanOrEqual(READY_SCORE);
    useAppStore.setState({ progress: all });
    renderDashboard();
    expect(screen.getByRole('link', { name: /Take a mock exam/ })).toHaveAttribute('href', '/mock');
  });

  it('ranks focus areas by points and links each straight into its drill', () => {
    renderDashboard();
    const focus = screen.getByRole('region', { name: 'Where your points are' });
    // Rows are identified by their accessible name, not their href, so a row
    // pointing at the wrong place fails here instead of being filtered out.
    const rows = within(focus).getAllByRole('link', { name: /more exam points if mastered$/ });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(4);
    // Straight into the session, never via the launcher.
    for (const row of rows) expect(row.getAttribute('href')).toMatch(/^\/drill\/run\?scope=(category|nemesis|flagged)/);
    // The user's own flagged set is always given a slot.
    expect(within(focus).getByRole('link', { name: /^Your flagged questions/ })).toHaveAttribute('href', '/drill/run?scope=flagged');
    // The gains are listed in descending order.
    const gains = rows.map((a) => Number(/about ([\d.]+) more/.exec(a.getAttribute('aria-label') ?? '')?.[1]));
    expect([...gains].sort((a, b) => b - a)).toEqual(gains);
  });

  it('links the nemesis set straight into its drill when that is where the points are', () => {
    // Everything mastered except 20 questions missed over and over, spread
    // across topics: the nemesis row now holds more points than any one topic.
    const all = [...federalQuestions(), ...stateQuestions(STATE)];
    const missed = new Set(all.filter((_, i) => i % 15 === 0).slice(0, 20).map((q) => q.id));
    useAppStore.setState({
      progress: Object.fromEntries(
        all.map((q) => [
          q.id,
          missed.has(q.id)
            ? progressEntry({ seen: 6, correct: 1, wrong: NEMESIS_WRONG_THRESHOLD + 2, lastSeen: NOW, dueAt: NOW + DAY })
            : progressEntry({ seen: 3, correct: 3, consecutiveCorrect: 3, lastSeen: NOW, dueAt: NOW + DAY }),
        ]),
      ),
    });
    renderDashboard();
    const focus = screen.getByRole('region', { name: 'Where your points are' });
    const [top] = within(focus).getAllByRole('link', { name: /more exam points if mastered$/ });
    expect(top).toHaveAccessibleName(/^Questions you keep missing/);
    expect(top).toHaveAttribute('href', '/drill/run?scope=nemesis');
    expect(within(focus).getByText('Nemesis')).toBeInTheDocument();
  });

  it('states mastered out of total for the federal and the Bundesland questions separately', () => {
    // Seeded: 40 federal mastered. Two state questions are dropped so the state
    // count (8) cannot coincide with any slice of the federal one.
    const withoutTwo = { ...progress };
    for (const q of stateQuestions(STATE).slice(0, 2)) delete withoutTwo[q.id];
    useAppStore.setState({ progress: withoutTwo });
    renderDashboard();
    const mastery = screen.getByRole('region', { name: 'Your 310 questions' });
    expect(within(mastery).getByText('Federal questions')).toBeInTheDocument();
    expect(within(mastery).getByText('40 of 300 mastered')).toBeInTheDocument();
    expect(within(mastery).getByText('Baden-Württemberg questions')).toBeInTheDocument();
    expect(within(mastery).getByText('8 of 10 mastered')).toBeInTheDocument();
    // No separate "seen" line: the filled part of each bar is what was seen.
    expect(within(mastery).queryByText(/seen/)).not.toBeInTheDocument();
    expect(within(mastery).getByText('Right twice in a row, without hints')).toBeInTheDocument();
    expect(within(mastery).getByRole('link', { name: 'Worlds' })).toHaveAttribute('href', '/worlds');
  });

  it('labels the mock taken in another Bundesland and keeps it out of the trend', () => {
    const { container } = renderDashboard();

    expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(1);
    expect(container.querySelectorAll('.recharts-dot')).toHaveLength(3);
    expect(container.querySelectorAll('.recharts-reference-line')).toHaveLength(1);

    const description = screen
      .queryAllByText(/^Chart: /)
      .map((el) => el.textContent ?? '')
      .find((text) => text.includes('of 33') && !text.includes('Pass mark'));
    expect(description).toContain('14 of 33');
    expect(description).toContain('26 of 33');
    expect(description).not.toContain('20 of 33');
    expect(screen.getByText('Bayern')).toBeInTheDocument();
  });

  it('lists the three most recent attempts and discloses the rest', () => {
    renderDashboard();
    const history = screen.getByRole('region', { name: 'Mock exam history' });
    const reviewLinks = () => within(history).getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/review/'));
    expect(reviewLinks().map((a) => a.getAttribute('href'))).toEqual(['/review/m3', '/review/m2', '/review/m4']);
    fireEvent.click(within(history).getByRole('button', { name: 'All 4 attempts' }));
    expect(reviewLinks()).toHaveLength(4);
  });

  it('gives every chart a text alternative rather than a bare svg', () => {
    const { container } = renderDashboard();
    const written = screen.queryAllByText(/^Chart: /).map((el) => el.textContent ?? '');
    const labelled = screen
      .queryAllByRole('img')
      .map((el) => el.getAttribute('aria-label') ?? '')
      .filter((label) => label.startsWith('Chart: '));
    const all = [...written, ...labelled];

    // readiness, focus, two mastery bars, streak, mock trend.
    expect(all.length).toBeGreaterThanOrEqual(6);
    expect(all.some((text) => text.includes('Pass mark'))).toBe(true);
    expect(all.some((text) => text.includes('Mastered:'))).toBe(true);
    expect(all.some((text) => text.includes('Practised today'))).toBe(true);
    expect(container.querySelectorAll('svg[aria-hidden="true"]').length).toBeGreaterThan(0);
  });

  it('no longer shows XP or the old stat tiles', () => {
    renderDashboard();
    expect(screen.queryByText('XP')).toBeNull();
    expect(screen.queryByText('420')).toBeNull();
  });
});

describe('Dashboard and existing users’ stored data', () => {
  it('renders a record already in IndexedDB and leaves it exactly as it was', async () => {
    // Write the record the way the app itself does, then load it the way a
    // returning user's app would — this is the path every existing user takes.
    await saveSettings({ state: STATE, onboarded: true }, NOW);
    await putQuestionProgressBulk(seededProgress(), NOW);
    await appendMock(mock('stored', 25, NOW - DAY), NOW);
    await markPracticeDay(dayKey(NOW), NOW);
    await addXp(1240, NOW);
    useAppStore.setState({ hydrated: false });
    await useAppStore.getState().reloadFromDb();

    const before = await loadProgressDoc();
    expect(Object.keys(before.progress)).toHaveLength(60);

    renderDashboard();
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      String(readinessScore(STATE, before.progress).score),
    );
    fireEvent.click(screen.getByRole('link', { name: /Review due questions/ }));

    const after = await loadProgressDoc();
    expect(after).toEqual(before);
  });
});

describe('Dashboard with no state selected', () => {
  it('sends the user to settings instead of rendering a meaningless meter', () => {
    renderDashboard();
    expect(screen.getByText('Answer a few questions to see your predicted score.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
