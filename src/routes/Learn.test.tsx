// The Learn screen: review first when something is due, then the world path,
// then the collapsed weak-spot sets. It replaced a separate Drill tab.
import 'fake-indexeddb/auto';

import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, Navigate, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import WorldMap from './WorldMap';
import { I18nProvider } from '@/i18n/useT';
import { closeDb, deleteDb } from '@/lib/db';
import { activeDeck } from '@/lib/deck';
import { worldsOf } from '@/lib/curriculum';
import { useAppStore } from '@/store';
import { LevelTile } from '@/components/LevelTile';
import type { QuestionProgress } from '@/types';

async function freshStore(): Promise<void> {
  await closeDb();
  await deleteDb();
  useAppStore.setState({ hydrated: false, progress: {}, sessions: [], mocks: [], practiceDays: {}, badges: {}, xp: 0 });
  await useAppStore.getState().hydrate();
  await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
}

function entry(over: Partial<QuestionProgress>): QuestionProgress {
  return {
    seen: 0, correct: 0, wrong: 0, consecutiveCorrect: 0, hintsUsed: 0, lastSeen: 0,
    ease: 2.5, dueAt: 0, flagged: false, note: '', updatedAt: 0, ...over,
  };
}

/** `count` questions answered right once; the first `due` of them are due now. */
function seed(count: number, due: number): void {
  const later = Date.now() + 86_400_000;
  useAppStore.setState({
    progress: Object.fromEntries(
      activeDeck('BW')
        .slice(0, count)
        .map((q, i) => [q.id, entry({ seen: 1, correct: 1, consecutiveCorrect: 1, dueAt: i < due ? 0 : later })]),
    ),
  });
}

function renderLearn(path = '/worlds') {
  const router = createMemoryRouter(
    [
      { path: '/worlds', element: <WorldMap /> },
      { path: '/drill', element: <Navigate to={{ pathname: '/worlds', hash: '#practice' }} replace /> },
      { path: '/drill/run', element: <div>runner</div> },
    ],
    { initialEntries: [path] },
  );
  render(
    <I18nProvider initialLocale="en">
      <RouterProvider router={router} />
    </I18nProvider>,
  );
  return router;
}

const practiceLinks = (): HTMLElement[] =>
  screen.getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/drill/run'));

beforeEach(freshStore);

describe('Learn — review first', () => {
  it('shows no review card when nothing is due', () => {
    seed(5, 0);
    renderLearn();
    expect(screen.queryByTestId('review-card')).toBeNull();
  });

  it('leads with the same review action as the dashboard: one drill, the backlog stated', () => {
    seed(40, 25);
    renderLearn();
    const card = screen.getByTestId('review-card');
    const action = within(card).getByRole('link', { name: /Review due questions/ });
    expect(action).toHaveAttribute('href', '/drill/run?scope=due&size=10');
    expect(action).toHaveTextContent('10 now · 15 more waiting after this');
    // Above the path, not below it.
    const firstWorld = screen.getAllByTestId('practise-world')[0]!;
    expect(card.compareDocumentPosition(firstWorld) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('never promises more than are due', () => {
    seed(40, 3);
    renderLearn();
    expect(screen.getByRole('link', { name: /Review due questions/ })).toHaveTextContent('3 now');
  });
});

describe('Learn — practise a world', () => {
  it('gives every world a drill over its own questions', () => {
    renderLearn();
    const links = screen.getAllByTestId('practise-world');
    const worlds = worldsOf('BW');
    expect(links).toHaveLength(worlds.length);
    links.forEach((link, i) => {
      expect(link).toHaveAttribute('href', `/drill/run?scope=world&world=${encodeURIComponent(worlds[i]!.id)}&size=10`);
    });
  });

  it('offers new questions only, per world, with how many are left', () => {
    renderLearn();
    const world = worldsOf('BW')[0]!;
    const unique = new Set(world.levels.flatMap((level) => level.questionIds)).size;
    const link = screen.getAllByTestId('practise-world-new')[0]!;
    expect(link).toHaveAttribute('href', `/drill/run?scope=new&world=${encodeURIComponent(world.id)}&size=10`);
    expect(link).toHaveTextContent(`New questions only${unique}`);
  });

  it('drops the new-only row once a world has nothing new left', async () => {
    const world = worldsOf('BW')[0]!;
    const ids = [...new Set(world.levels.flatMap((level) => level.questionIds))];
    useAppStore.setState({ progress: Object.fromEntries(ids.map((id) => [id, entry({ seen: 1, correct: 1, consecutiveCorrect: 1 })])) });
    renderLearn();
    expect(screen.getAllByTestId('practise-world-new')).toHaveLength(worldsOf('BW').length - 1);
  });

  it('says how many questions have been seen so far', () => {
    seed(40, 0);
    renderLearn();
    expect(screen.getByTestId('learn-seen')).toHaveTextContent(`40 of ${activeDeck('BW').length} questions seen`);
  });

  it('has no topic list: the upstream categories did not match the worlds', () => {
    renderLearn();
    expect(screen.queryByText('By topic')).toBeNull();
    expect(practiceLinks().some((a) => a.getAttribute('href')?.includes('scope=category'))).toBe(false);
  });
});

describe('Learn — weak spots', () => {
  it('is collapsed by default, and open when arriving from the old /drill URL', () => {
    renderLearn();
    expect(screen.getByTestId('weak-spots')).not.toHaveAttribute('open');
  });

  it('opens when arriving from the old /drill URL', () => {
    const router = renderLearn('/drill');
    expect(router.state.location.pathname).toBe('/worlds');
    expect(screen.getByTestId('weak-spots')).toHaveAttribute('open');
  });

  it('counts the missed, nemesis and flagged sets and links each to its drill', async () => {
    const deck = activeDeck('BW');
    useAppStore.setState({
      progress: {
        [deck[0]!.id]: entry({ seen: 1, wrong: 1 }),
        [deck[1]!.id]: entry({ seen: 1, wrong: 1 }),
        [deck[2]!.id]: entry({ seen: 1, correct: 1, consecutiveCorrect: 1 }),
      },
    });
    await useAppStore.getState().toggleFlag(deck[5]!.id);
    renderLearn();
    const missed = screen.getByTestId('set-missed');
    expect(within(missed).getByText('2')).toBeInTheDocument();
    expect(within(missed).getByRole('link')).toHaveAttribute('href', '/drill/run?scope=missed&size=10');
    expect(within(screen.getByTestId('set-flagged')).getByRole('link')).toHaveAttribute('href', '/drill/run?scope=flagged&size=10');
    // 2 missed + 0 nemesis + 1 flagged.
    expect(within(screen.getByTestId('weak-spots').querySelector('summary')!).getByText('3 questions')).toBeInTheDocument();
    // No overlap, so the rows add up to the header and need no note.
    expect(screen.queryByTestId('weak-spots-overlap')).toBeNull();
  });

  it('keeps an empty set visible with what would fill it, but not as a link', () => {
    renderLearn();
    const flagged = screen.getByTestId('set-flagged');
    expect(within(flagged).getByText('Tap the star on any question to add it')).toBeInTheDocument();
    expect(within(flagged).queryByRole('link')).toBeNull();
    expect(within(screen.getByTestId('set-nemesis')).queryByRole('link')).toBeNull();
    expect(within(screen.getByTestId('set-missed')).queryByRole('link')).toBeNull();
  });

  it('applies the chosen size to every practice link, but not to the review, which matches the dashboard', () => {
    seed(40, 25);
    renderLearn();
    fireEvent.click(screen.getByRole('radio', { name: '20' }));
    expect(screen.getByRole('radio', { name: '20' })).toHaveAttribute('aria-checked', 'true');
    const links = practiceLinks().filter((a) => !a.getAttribute('href')?.includes('scope=due'));
    expect(links.length).toBeGreaterThan(5);
    for (const a of links) expect(a.getAttribute('href')).toMatch(/[?&]size=20$/);
    expect(screen.getByRole('link', { name: /Review due questions/ })).toHaveAttribute('href', '/drill/run?scope=due&size=10');
  });

  it('counts each weak spot once, even when it is missed, a nemesis and flagged at once', async () => {
    const deck = activeDeck('BW');
    useAppStore.setState({
      progress: { [deck[0]!.id]: entry({ seen: 5, wrong: 5, flagged: true }) },
    });
    renderLearn();
    expect(within(screen.getByTestId('set-missed')).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByTestId('set-nemesis')).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByTestId('set-flagged')).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByTestId('weak-spots').querySelector('summary')!).getByText('1 questions')).toBeInTheDocument();
    // 1 + 1 + 1 rows under a header of 1: say why they do not add up.
    expect(screen.getByTestId('weak-spots-overlap')).toHaveTextContent('the total counts it once');
  });

  it('keeps the whole-deck set apart from the weak spots it is not', () => {
    renderLearn();
    const weakList = screen.getByTestId('set-missed').closest('ul');
    expect(weakList).not.toContainElement(screen.getByTestId('set-all'));
  });

  it('offers the real exam length as a size', () => {
    renderLearn();
    expect(screen.getByRole('radio', { name: '33' })).toBeInTheDocument();
  });
});

describe('Level tile — honest "cleared"', () => {
  const level = worldsOf('BW')[0]!.levels[0]!;
  const total = level.questionIds.length;
  const tile = (right: number, cleared: boolean) =>
    render(
      <MemoryRouter>
        <I18nProvider initialLocale="en">
          <ul>
            <LevelTile
              level={level}
              counts={{ mastered: 0, familiar: right, learning: total - right, new: 0 }}
              cleared={cleared}
              recommended={false}
            />
          </ul>
        </I18nProvider>
      </MemoryRouter>,
    );

  it('says Cleared when enough are right now', () => {
    tile(total, true);
    expect(screen.getByTestId('level-right')).toHaveTextContent(`${total} right once · Cleared`);
  });

  it('names both right steps, mastered first, and leaves out an empty one', () => {
    render(
      <MemoryRouter>
        <I18nProvider initialLocale="en">
          <ul>
            <LevelTile
              level={level}
              counts={{ mastered: 8, familiar: 1, learning: total - 9, new: 0 }}
              cleared
              recommended={false}
            />
          </ul>
        </I18nProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('level-right')).toHaveTextContent('8 mastered · 1 right once · Cleared');
  });

  it('says Passed and how many to review when a past run cleared it but fewer are right now', () => {
    tile(3, true);
    expect(screen.getByTestId('level-right')).toHaveTextContent(`3 right once · Passed · ${total - 3} to review`);
  });
});
