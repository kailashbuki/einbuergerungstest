// jsdom has no IndexedDB; this installs an in-memory implementation on
// globalThis and must come before anything that opens the database.
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { allLevels, worldsOf } from '@/lib/curriculum';
import { estimatedSessionsToReady, outlookFor, PASS_MARK, READY_SCORE, readinessScore } from '@/lib/readiness';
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

/** The readiness card's heading: whether the user would pass, in words. */
const verdict = (): HTMLElement => document.getElementById('dash-readiness')!;
const readinessCard = (): HTMLElement => verdict().closest('section')!;

function renderDashboard(now: number = NOW, locale: 'en' | 'de' = 'en') {
  return render(
    <I18nProvider initialLocale={locale}>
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

  it('titles the page with the app name, in German, like the other tab screens', () => {
    renderDashboard();
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent(/^Einbürgerungstest$/);
    expect(within(h1).getByTestId('brand')).toHaveAttribute('lang', 'de');
    // Shrinks on a narrow phone rather than running under the Settings gear.
    expect(within(h1).getByTestId('brand').className).toMatch(/text-\[min\(34px,/);
  });

  it('shows one welcome instead of a wall of zeros or a fake 8.25 / 33', () => {
    const { container } = renderDashboard();

    expect(screen.getByText('Let’s get you to 17 of 33.')).toBeInTheDocument();
    // No verdict before any answer.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Einbürgerungstest$/);
    expect(document.getElementById('dash-readiness')).toBeNull();
    // `readinessScore` returns 8.25/33 at zero progress; that must not surface.
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(container.textContent).not.toMatch(/NaN|Infinity|8\.25/);
    // None of the data sections render for a user with no data.
    expect(screen.queryByText('Where your points are')).toBeNull();
    expect(screen.queryByText('Activity')).toBeNull();
  });

  it('keeps the normal dashboard, streak and mocks included, when only another Bundesland’s questions were answered', () => {
    // Practised in Bayern only (its 10 questions, a mock), then switched to BW:
    // nothing in this deck was answered, but the history is the user's own.
    const bayern = stateQuestions('BY').map((q) => q.id);
    useAppStore.setState({
      progress: { [bayern[0]!]: progressEntry({ seen: 1, correct: 1, consecutiveCorrect: 1, dueAt: NOW + DAY }) },
      practiceDays: { [dayKey(NOW)]: true },
      mocks: [mock('by-1', 20, NOW - DAY, 'BY')],
    });
    renderDashboard();
    expect(screen.queryByText('Let’s get you to 17 of 33.')).toBeNull();
    expect(verdict()).toBeInTheDocument();
    const activity = screen.getByRole('region', { name: 'Activity' });
    expect(within(activity).getByTestId('streak-row')).toBeInTheDocument();
    // The Bayern mock, yesterday, is dotted on the week and listed under it.
    expect(within(activity).getByTestId('streak-row').querySelectorAll('[data-mock="true"]')).toHaveLength(1);
  });

  it.each([
    ['a practice day', { practiceDays: { [dayKey(NOW)]: true } }],
    ['a mock attempt', { mocks: [mock('m-1', 20, NOW - DAY, 'BY')] }],
    [
      'a finished session',
      {
        sessions: [
          {
            id: 's-1',
            mode: 'learn',
            state: 'BY',
            startedAt: NOW - DAY,
            finishedAt: NOW - DAY,
            answers: [],
            correct: 0,
            total: 0,
          },
        ],
      },
    ],
  ] as const)('counts %s alone as history', (_label, slice) => {
    useAppStore.setState(slice);
    renderDashboard();
    expect(screen.queryByText('Let’s get you to 17 of 33.')).toBeNull();
  });

  it('gives exactly one next action: the first level', () => {
    renderDashboard();
    const first = allLevels(STATE)[0]!;
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', `/level/${first.id}`);
    expect(links[0]).toHaveTextContent(`Start: ${first.name}`);
  });

  it('names the first level in the interface language', async () => {
    renderDashboard(NOW, 'de');
    expect(await screen.findByRole('link', { name: /^Starten: Die NS-Diktatur/ })).toBeInTheDocument();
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

    // No percentage anywhere: the chance is a label in the title, not a figure.
    expect(readinessCard().textContent).not.toMatch(/%/);
    const expectedLine = screen.getByTestId('readiness-expected');
    expect(expectedLine).toHaveTextContent(new RegExp(`^${Math.round(expected.score)}\\s*of 33 right$`));
    expect(screen.getByTestId('readiness-needed')).toHaveTextContent(`${expected.passMark} needed`);
  });

  it('heads the readiness card with the pass outlook in words; the Bundesland under the title, seen in the card', () => {
    const { passChance } = readinessScore(STATE, progress);
    // Seeded: below the pass mark, with some chance left.
    expect(outlookFor(passChance)).toBe('unlikely');
    renderDashboard();
    expect(verdict()).toHaveAttribute('data-outlook', 'unlikely');
    expect(verdict()).toHaveAccessibleName('Unlikely to pass');
    expect(verdict().tagName).toBe('H3');
    // The card is headed by the question; the verdict answers it.
    expect(readinessCard()).toHaveAccessibleName('Would you pass today? Unlikely to pass');
    expect(within(readinessCard()).getByRole('heading', { level: 2 })).toHaveTextContent('Would you pass today?');
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent(/^Einbürgerungstest$/);
    const sub = h1.nextElementSibling!;
    // Seeded: 50 federal and all 10 Bundesland questions answered.
    expect(sub).toHaveTextContent(/^Baden-Württemberg$/);
    expect(within(readinessCard()).getByTestId('readiness-seen')).toHaveTextContent(/^60 of 310 seen/);
    expect(sub.querySelector('bdi')).toHaveTextContent('Baden-Württemberg');
  });

  it('puts the action under the score as one full-width button, its detail inside it under the label', () => {
    renderDashboard();
    const action = screen.getByRole('link', { name: /^Review due questions/ });
    expect(action.firstElementChild).toHaveTextContent(/^Review due questions$/);
    // The detail is the button's second line, not a caption outside it.
    const detail = within(action).getByTestId('action-detail');
    expect(action.lastElementChild).toBe(detail);
    expect(detail).toHaveTextContent(/now/);
    expect(action.className).toContain('min-h-[50px]');
    const hero = readinessCard();
    expect(hero.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('colours a passed attempt green and a failed one red in the history', () => {
    renderDashboard();
    const history = screen.getByRole('region', { name: 'Activity' });
    fireEvent.click(within(history).getByRole('button', { name: 'All 4 attempts' }));
    const row = (id: string) =>
      within(history)
        .getAllByRole('link')
        .find((a) => a.getAttribute('href') === `/review/${id}`)!;
    expect(within(row('m2')).getByText('Passed')).toHaveClass('text-correct');
    expect(within(row('m1')).getByText('Not passed')).toHaveClass('text-wrong');
    expect(within(row('m1')).getByText(/2026/)).toBeInTheDocument();
  });

  it('estimates the remaining work from the engine, not from a guess', () => {
    const sessions = estimatedSessionsToReady(STATE, progress);
    renderDashboard();
    expect(sessions).not.toBeNull();
    expect(screen.getByText(`About ${sessions} sessions to go`)).toBeInTheDocument();
  });

  it('leaves mocks out of the readiness card: the mock history lists them', () => {
    renderDashboard();
    expect(within(readinessCard()).queryByText(/Last mock|26 of 33|20 of 33/)).toBeNull();
    expect(screen.getByRole('region', { name: 'Activity' })).toBeInTheDocument();
  });

  it('offers one drill of due reviews first, with the backlog stated', () => {
    // Every seeded row has dueAt 0, so all 60 answered questions are due.
    renderDashboard();
    const action = screen.getByRole('link', { name: /Review due questions/ });
    expect(action).toHaveAttribute('href', '/drill/run?scope=due&size=10');
    expect(within(action).getByTestId('action-detail')).toHaveTextContent(
      `${DEFAULT_DRILL_SIZE} now · ${60 - DEFAULT_DRILL_SIZE} more waiting after this`,
    );
  });

  it('continues with the recommended level when nothing is due', () => {
    useAppStore.setState({ progress: notDue(progress) });
    renderDashboard();
    const action = screen.getByRole('link', { name: /^Continue: / });
    expect(action.getAttribute('href')).toMatch(/^\/level\//);
    // Named by topic, with its world underneath, not by a "level 8.1" number.
    expect(action.textContent).not.toMatch(/level \d/);
    const caption = within(action).getByTestId('action-detail').textContent ?? '';
    expect(worldsOf(STATE).some((w) => caption === w.name)).toBe(true);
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
    expect(readinessScore(STATE, all).passChance).toBeGreaterThanOrEqual(0.95);
    expect(verdict()).toHaveAccessibleName('Very likely to pass');
  });

  it('asks for a donation at the bottom only once the verdict is "Very likely to pass"', () => {
    const mastered = progressEntry({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: NOW, dueAt: NOW + DAY });
    const all = Object.fromEntries([...federalQuestions(), ...stateQuestions(STATE)].map((q) => [q.id, mastered]));
    expect(outlookFor(readinessScore(STATE, all, NOW).passChance)).toBe('veryLikely');
    useAppStore.setState({ progress: all });
    renderDashboard();
    const group = screen.getByRole('region', { name: 'Support' });
    expect(within(group).getByRole('link', { name: /^Donate\s*\(PayPal\)$/ })).toHaveAttribute(
      'href',
      'https://paypal.me/kailashbuki',
    );
    expect(within(group).getByTestId('support-footer')).toHaveTextContent('If this app helped you prepare');
    // Last on the page, after the activity.
    expect(group.parentElement!.lastElementChild).toBe(group);
    cleanup();

    // "Likely" is not enough.
    const some = Object.fromEntries(
      [...federalQuestions().slice(0, 120), ...stateQuestions(STATE)].map((q) => [q.id, mastered]),
    );
    expect(outlookFor(readinessScore(STATE, some, NOW).passChance)).toBe('likely');
    useAppStore.setState({ progress: some });
    renderDashboard();
    expect(screen.queryByTestId('support-footer')).toBeNull();
  });

  it('is ready when the card says "Likely to pass", even below a score of 21: mock, green gauge, no sessions line', () => {
    const mastered = progressEntry({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: NOW, dueAt: NOW + DAY });
    const some = Object.fromEntries(
      [...federalQuestions().slice(0, 120), ...stateQuestions(STATE)].map((q) => [q.id, mastered]),
    );
    const r = readinessScore(STATE, some, NOW);
    expect(r.score).toBeLessThan(READY_SCORE);
    expect(outlookFor(r.passChance)).toBe('likely');
    useAppStore.setState({ progress: some });
    renderDashboard();
    expect(verdict()).toHaveAccessibleName('Likely to pass');
    expect(screen.getByRole('link', { name: /Take a mock exam/ })).toHaveAttribute('href', '/mock');
    expect(screen.getByTestId('readiness-fill')).toHaveClass('stroke-correct');
    expect(screen.queryByText(/sessions to go/)).toBeNull();
    expect(screen.queryByTestId('readiness-to-ready')).toBeNull();
  });

  it('is not ready at "Could go either way": keep learning, accent gauge, sessions to go', () => {
    const mastered = progressEntry({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: NOW, dueAt: NOW + DAY });
    const some = Object.fromEntries(
      [...federalQuestions().slice(0, 90), ...stateQuestions(STATE)].map((q) => [q.id, mastered]),
    );
    expect(outlookFor(readinessScore(STATE, some, NOW).passChance)).toBe('tossUp');
    useAppStore.setState({ progress: some });
    renderDashboard();
    expect(screen.queryByRole('link', { name: /Take a mock exam/ })).toBeNull();
    expect(screen.getByTestId('readiness-fill')).toHaveClass('stroke-accent');
    expect(screen.getByText(/sessions to go/)).toBeInTheDocument();
  });

  it('ages the prediction: two months away from a deck mastered once is no longer "Very likely"', () => {
    const all = Object.fromEntries(
      [...federalQuestions(), ...stateQuestions(STATE)].map((q) => [
        q.id,
        progressEntry({ seen: 2, correct: 2, consecutiveCorrect: 2, lastSeen: NOW, dueAt: NOW + DAY }),
      ]),
    );
    useAppStore.setState({ progress: all });
    renderDashboard(NOW + 60 * DAY);
    expect(verdict()).not.toHaveAccessibleName('Very likely to pass');
  });

  it('has no "Where your points are" card: weak-spot practice lives under Learn', () => {
    renderDashboard();
    expect(screen.queryByRole('region', { name: 'Where your points are' })).toBeNull();
    expect(screen.queryByText(/more exam points if mastered/)).toBeNull();
  });

  it('counts the whole deck inside the readiness card, one square per question, a key row per ladder step, the seen count linking to Learn', () => {
    // Seeded: 40 federal + 10 Bundesland mastered, 10 missed. Two state
    // questions are dropped so no count coincides with another.
    const withoutTwo = { ...progress };
    for (const q of stateQuestions(STATE).slice(0, 2)) delete withoutTwo[q.id];
    useAppStore.setState({ progress: withoutTwo });
    renderDashboard();
    const mastery = screen.getByRole('region', { name: '58 of 310 seen' });
    const row = (step: string) => mastery.querySelector<HTMLElement>(`li[data-step="${step}"]`)!.textContent;
    expect(row('mastered')).toMatch(/^48 mastered:/);
    expect(row('familiar')).toMatch(/^0 right once:/);
    expect(row('learning')).toMatch(/^10 missed:/);
    expect(row('new')).toMatch(/^252 not tried:/);
    // Beside the gauge, in the same card; no separate section further down.
    expect(readinessCard()).toContainElement(mastery);
    expect(within(mastery).getByRole('link', { name: '58 of 310 seen' })).toHaveAttribute('href', '/worlds');
    expect(screen.getAllByRole('region', { name: '58 of 310 seen' })).toHaveLength(1);
    // Seen = answered at least once: 50 federal + 8 Bundesland.
    expect(screen.getByTestId('readiness-seen')).toHaveTextContent(/^58 of 310 seen/);
  });

  it('labels the mock taken in another Bundesland and keeps it out of the trend', async () => {
    const { container } = renderDashboard();

    // The chart is lazy-loaded (Recharts stays out of the Dashboard chunk).
    await waitFor(() => expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(1));
    expect(container.querySelectorAll('.recharts-dot')).toHaveLength(3);
    expect(container.querySelectorAll('.recharts-reference-line')).toHaveLength(1);

    const description = screen
      .queryAllByText(/^Chart: /)
      .map((el) => el.textContent ?? '')
      .find((text) => text.includes('of 33') && !text.includes('needed'));
    expect(description).toContain('14 of 33');
    expect(description).toContain('26 of 33');
    expect(description).not.toContain('20 of 33');
    expect(screen.getByText('Bayern')).toBeInTheDocument();
  });

  it('titles the mock chart and list, with the scale beside the title', async () => {
    const { container } = renderDashboard();
    const activity = screen.getByRole('region', { name: 'Activity' });
    const mocks = within(activity).getByRole('region', { name: 'Mock exams' });
    expect(within(mocks).getByRole('heading', { level: 3, name: 'Mock exams' })).toBeInTheDocument();
    expect(within(mocks).getByTestId('mock-scale')).toHaveTextContent('Score out of 33, pass mark 17');
    // The chart and the attempts sit under that title; the streak row does not.
    await waitFor(() => expect(mocks.querySelector('.recharts-line-curve')).not.toBeNull());
    expect(
      within(mocks)
        .getAllByRole('link')
        .some((a) => a.getAttribute('href') === '/review/m3'),
    ).toBe(true);
    expect(within(mocks).queryByTestId('streak-row')).toBeNull();
    expect(container.querySelector('[data-testid="streak-row"]')).not.toBeNull();
  });

  it('lists the three most recent attempts and discloses the rest', () => {
    renderDashboard();
    const history = screen.getByRole('region', { name: 'Activity' });
    const reviewLinks = () =>
      within(history)
        .getAllByRole('link')
        .filter((a) => a.getAttribute('href')?.startsWith('/review/'));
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

    // readiness, streak, mock trend. The question rows are text, not a chart.
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all.some((text) => text.includes(`${PASS_MARK} needed`) && text.includes('Unlikely to pass'))).toBe(true);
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
    const { score, passMark } = readinessScore(STATE, before.progress);
    expect(screen.getByTestId('readiness-expected')).toHaveTextContent(
      new RegExp(`^${Math.min(Math.round(score), passMark - 1)}\\s*of 33 right$`),
    );
    fireEvent.click(screen.getByRole('link', { name: /Review due questions/ }));

    const after = await loadProgressDoc();
    expect(after).toEqual(before);
  });
});

describe('Dashboard with no state selected', () => {
  it('sends the user to settings instead of rendering a meaningless meter', () => {
    renderDashboard();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Einbürgerungstest$/);
    expect(screen.getByText('Answer a few questions to see your predicted score.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
