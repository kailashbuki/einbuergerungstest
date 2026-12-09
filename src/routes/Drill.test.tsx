// jsdom has no IndexedDB and the store reads from it; this must be the first import.
import 'fake-indexeddb/auto';

import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import Drill from './Drill';
import { I18nProvider } from '@/i18n/useT';
import { closeDb, deleteDb } from '@/lib/db';
import { useAppStore } from '@/store';
import { activeDeck } from '@/lib/deck';
import { categoryStrength } from '@/lib/mastery';
import { topicsByGain } from '@/lib/nextStep';
import type { QuestionProgress } from '@/types';

/**
 * A genuinely empty browser for every test: the Zustand singleton is reset AND
 * the IndexedDB database is deleted, then hydrated fresh.
 * (Pattern copied from `src/store/index.test.ts`.)
 */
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

type MemoryRouter = ReturnType<typeof createMemoryRouter>;

/** Renders `Drill` at `initialPath`, plus stub destinations so a real navigation is observable. */
function renderDrill(initialPath = '/drill'): MemoryRouter {
  const router = createMemoryRouter(
    [
      { path: '/drill', element: <Drill /> },
      { path: '/drill/run', element: <div>runner</div> },
      { path: '/worlds', element: <div>worlds</div> },
    ],
    { initialEntries: [initialPath] },
  );

  render(
    <I18nProvider initialLocale="en">
      <RouterProvider router={router} />
    </I18nProvider>,
  );

  return router;
}

function entry(over: Partial<QuestionProgress>): QuestionProgress {
  return {
    seen: 0, correct: 0, wrong: 0, consecutiveCorrect: 0, hintsUsed: 0, lastSeen: 0,
    ease: 2.5, dueAt: 0, flagged: false, note: '', updatedAt: 0, ...over,
  };
}

/** `count` answered questions from the start of the BW deck; the first `due` of them are due now. */
function seed(count: number, due: number): void {
  const deck = activeDeck('BW');
  const later = Date.now() + 86_400_000;
  useAppStore.setState({
    progress: Object.fromEntries(
      deck.slice(0, count).map((q, i) => [q.id, entry({ seen: 1, correct: 1, consecutiveCorrect: 1, dueAt: i < due ? 0 : later })]),
    ),
  });
}

/** One step of the ladder per question, in turn: mastered, right once, missed, not tried. */
function seedMixed(): void {
  const deck = activeDeck('BW');
  const later = Date.now() + 86_400_000;
  const steps = [
    entry({ seen: 2, correct: 2, consecutiveCorrect: 2, dueAt: later }),
    entry({ seen: 1, correct: 1, consecutiveCorrect: 1, dueAt: later }),
    entry({ seen: 1, wrong: 1, dueAt: later }),
    null,
  ];
  useAppStore.setState({
    progress: Object.fromEntries(
      deck.flatMap((q, i) => {
        const step = steps[i % 4];
        return step === null || step === undefined ? [] : [[q.id, step]];
      }),
    ),
  });
}

async function onboarded(): Promise<void> {
  await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
}

describe('Drill launcher — no separate "seen" card', () => {
  it('does not show a questions-seen card: the topic bars already show what has been seen', async () => {
    await onboarded();
    seed(42, 0);
    renderDrill();
    expect(screen.queryByTestId('drill-seen')).not.toBeInTheDocument();
    expect(screen.queryByText(/seen/i)).not.toBeInTheDocument();
  });
});

describe('Drill launcher — due for review', () => {
  it('shows an empty state for a brand-new user and renders no launch link for it', async () => {
    await onboarded();
    renderDrill();
    const dueCard = screen.getByTestId('scope-card-due');
    // A never-answered question is not "due for review": a fresh account has nothing to review yet.
    expect(within(dueCard).getByText('0')).toBeInTheDocument();
    expect(within(dueCard).queryByRole('link', { name: /review/i })).toBeNull();
    expect(within(dueCard).getByText('Nothing due for review. Play a level first.')).toBeInTheDocument();
    expect(within(dueCard).getByRole('link', { name: 'Worlds' })).toHaveAttribute('href', '/worlds');
  });

  it('says to come back later, not to play a level, once something has been answered', async () => {
    await onboarded();
    seed(5, 0);
    renderDrill();
    const dueCard = screen.getByTestId('scope-card-due');
    expect(within(dueCard).getByText(/Nothing due\. Come back tomorrow/)).toBeInTheDocument();
    expect(within(dueCard).queryByRole('link')).toBeNull();
  });

  it('says exactly how many questions the review starts: one drill, not the whole backlog', async () => {
    await onboarded();
    seed(40, 25);
    renderDrill();
    const dueCard = screen.getByTestId('scope-card-due');
    expect(within(dueCard).getByText('25')).toBeInTheDocument();
    expect(within(dueCard).getByRole('link', { name: 'Review 10 now' })).toHaveAttribute('href', '/drill/run?scope=due&size=10');
  });

  it('never promises more than are due', async () => {
    await onboarded();
    seed(40, 3);
    renderDrill();
    expect(screen.getByRole('link', { name: 'Review 3 now' })).toBeInTheDocument();
  });
});

describe('Drill launcher — questions per drill', () => {
  it('applies the chosen size to every link on the page', async () => {
    await onboarded();
    seed(40, 25);
    renderDrill();

    const twenty = screen.getByRole('radio', { name: '20' });
    expect(screen.getByRole('radio', { name: '10' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(twenty);
    expect(twenty).toHaveAttribute('aria-checked', 'true');

    expect(screen.getByRole('link', { name: 'Review 20 now' })).toHaveAttribute('href', '/drill/run?scope=due&size=20');
    const links = screen.getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/drill/run'));
    expect(links.length).toBeGreaterThan(5);
    for (const a of links) expect(a.getAttribute('href')).toMatch(/[?&]size=20$/);
  });

  it('offers the real exam length as a size', async () => {
    await onboarded();
    renderDrill();
    expect(screen.getByRole('radio', { name: '33' })).toBeInTheDocument();
  });
});

describe('Drill launcher — sets', () => {
  it('counts flagged questions from the store and links straight to the flagged runner', async () => {
    await onboarded();
    await useAppStore.getState().toggleFlag('F001');
    await useAppStore.getState().toggleFlag('F002');
    renderDrill();

    const flagged = screen.getByTestId('scope-card-flagged');
    expect(within(flagged).getByText('2')).toBeInTheDocument();
    expect(within(flagged).getByRole('link')).toHaveAttribute('href', '/drill/run?scope=flagged&size=10');
  });

  it('keeps an empty set visible with what would fill it, but not as a link', async () => {
    await onboarded();
    renderDrill();
    const flagged = screen.getByTestId('scope-card-flagged');
    expect(within(flagged).getByText('Tap the star on any question to add it')).toBeInTheDocument();
    expect(within(flagged).queryByRole('link')).toBeNull();
    const nemesis = screen.getByTestId('scope-card-nemesis');
    expect(within(nemesis).getByText('None yet: nothing missed 3 times')).toBeInTheDocument();
    expect(within(nemesis).queryByRole('link')).toBeNull();
  });

  it('offers the questions not answered yet as their own drill', async () => {
    await onboarded();
    seed(10, 0);
    renderDrill();
    const fresh = screen.getByTestId('scope-card-new');
    expect(within(fresh).getByText('300')).toBeInTheDocument();
    expect(within(fresh).getByRole('link')).toHaveAttribute('href', '/drill/run?scope=new&size=10');
  });
});

describe('Drill launcher — by topic', () => {
  it('shows every topic with its size and one count per ladder step, and no percentage', async () => {
    await onboarded();
    seedMixed();
    renderDrill();
    const deck = activeDeck('BW');
    for (const row of categoryStrength(deck, useAppStore.getState().progress)) {
      const el = screen.getByTestId(`scope-category-${row.category}`);
      expect(within(el).getByText(`${row.total} questions`)).toBeInTheDocument();
      expect(within(el).getByTestId('ladder-figures').textContent).toBe(
        `${row.counts.mastered} mastered${row.counts.familiar} right once${row.counts.learning} missed${row.counts.new} not tried`,
      );
      expect(el.textContent).not.toMatch(/%|strong/);
    }
  });

  it('sizes each ladder segment by its share of the topic, leaving not-tried as the empty track', async () => {
    await onboarded();
    seedMixed();
    renderDrill();
    const deck = activeDeck('BW');
    const rows = categoryStrength(deck, useAppStore.getState().progress);
    // Every step must occur somewhere, or this proves nothing.
    expect(rows.some((r) => r.counts.mastered > 0 && r.counts.familiar > 0 && r.counts.learning > 0 && r.counts.new > 0)).toBe(true);
    for (const row of rows) {
      const bar = within(screen.getByTestId(`scope-category-${row.category}`)).getByTestId('topic-ladder');
      const width = (step: string) => parseFloat(bar.querySelector<HTMLElement>(`[data-step="${step}"]`)?.style.inlineSize ?? '0');
      expect(width('mastered')).toBeCloseTo((row.counts.mastered / row.total) * 100, 6);
      expect(width('familiar')).toBeCloseTo((row.counts.familiar / row.total) * 100, 6);
      expect(width('learning')).toBeCloseTo((row.counts.learning / row.total) * 100, 6);
      expect(bar.querySelector('[data-step="new"]')).toBeNull();
    }
  });

  it('lists topics by exam points to gain, most first, and says so', async () => {
    await onboarded();
    seedMixed();
    renderDrill();
    const expected = topicsByGain(activeDeck('BW'), useAppStore.getState().progress).map((r) => r.category);
    const shown = [...screen.getByTestId('scope-card-category').querySelectorAll('[data-testid^="scope-category-"]')].map((el) =>
      el.getAttribute('data-testid')!.replace('scope-category-', ''),
    );
    expect(shown).toEqual(expected);
    expect(within(screen.getByTestId('scope-card-category')).getByText('Most points to gain')).toBeInTheDocument();
  });

  it('makes the numbers bold, so they read apart from their labels', async () => {
    await onboarded();
    seedMixed();
    renderDrill();
    const row = screen.getByTestId('scope-category-history-geography');
    expect([...row.querySelectorAll('strong')]).toHaveLength(4);
  });

  it('URL-encodes the category param on each topic row and round-trips cleanly', async () => {
    await onboarded();
    renderDrill();
    const row = screen.getByTestId('scope-category-history-geography');
    const href = within(row).getByRole('link').getAttribute('href') ?? '';
    const url = new URL(href, 'https://example.test');
    expect(url.pathname).toBe('/drill/run');
    expect(url.searchParams.get('scope')).toBe('category');
    expect(url.searchParams.get('category')).toBe('history-geography');
    expect(url.searchParams.get('size')).toBe('10');
  });
});
