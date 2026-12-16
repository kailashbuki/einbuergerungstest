// The Learn screen: review first when something is due, then the world path,
// with the weak-spot sets on their own tabs. It replaced a separate Drill tab.
import 'fake-indexeddb/auto';

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  // The remembered drill size is a device-local preference.
  localStorage.clear();
  await closeDb();
  await deleteDb();
  useAppStore.setState({ hydrated: false, progress: {}, sessions: [], mocks: [], practiceDays: {}, badges: {}, xp: 0 });
  await useAppStore.getState().hydrate();
  await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
}

function entry(over: Partial<QuestionProgress>): QuestionProgress {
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
    updatedAt: 0,
    ...over,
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

function renderLearn(
  path: string | { pathname: string; hash?: string; state?: unknown } = '/worlds',
  locale: 'en' | 'de' = 'en',
) {
  const router = createMemoryRouter(
    [
      { path: '/worlds', element: <WorldMap /> },
      { path: '/drill', element: <Navigate to={{ pathname: '/worlds', hash: '#practice' }} replace /> },
      { path: '/drill/run', element: <div>runner</div> },
    ],
    { initialEntries: [path] },
  );
  render(
    <I18nProvider initialLocale={locale}>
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
  it('gives the open world a drill over its own questions, and any world once opened', () => {
    renderLearn();
    const worlds = worldsOf('BW');
    const href = (id: string) => `/drill/run?scope=world&world=${encodeURIComponent(id)}&size=10`;
    expect(screen.getAllByTestId('practise-world').map((a) => a.getAttribute('href'))).toEqual([href(worlds[0]!.id)]);
    fireEvent.click(within(screen.getByTestId('topics')).getByText(worlds[3]!.name));
    expect(screen.getAllByTestId('practise-world').map((a) => a.getAttribute('href'))).toEqual([href(worlds[3]!.id)]);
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
    useAppStore.setState({
      progress: Object.fromEntries(ids.map((id) => [id, entry({ seen: 1, correct: 1, consecutiveCorrect: 1 })])),
    });
    renderLearn({ pathname: '/worlds', state: { world: world.id } });
    expect(screen.getByTestId('open-world')).toHaveAttribute('data-world', world.id);
    expect(screen.queryByTestId('practise-world-new')).toBeNull();
    expect(screen.getByTestId('practise-world')).toBeInTheDocument();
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
  const tab = (name: RegExp) => screen.getByRole('tab', { name });

  it('opens on the topics, and on the weak spots when arriving from the old /drill URL', () => {
    renderLearn();
    expect(tab(/^Topics$/)).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('weak-spots')).toBeNull();
  });

  it('opens the missed tab when arriving from the old /drill URL', () => {
    const router = renderLearn('/drill');
    expect(router.state.location.pathname).toBe('/worlds');
    expect(tab(/^Missed/)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('weak-spots')).toBeInTheDocument();
  });

  it('counts each set on its tab and links each to its drill', async () => {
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
    expect(tab(/^Missed/)).toHaveTextContent('Missed 2');
    expect(tab(/^Flagged/)).toHaveTextContent('Flagged 1');
    // Three answered, one flagged but never answered: still new.
    expect(tab(/^New/)).toHaveTextContent(`New ${deck.length - 3}`);

    fireEvent.click(tab(/^Missed/));
    const missed = screen.getByTestId('set-missed');
    expect(within(missed).getByText('2')).toBeInTheDocument();
    expect(within(missed).getByRole('link')).toHaveAttribute('href', '/drill/run?scope=missed&size=10');
    fireEvent.click(tab(/^Flagged/));
    expect(within(screen.getByTestId('set-flagged')).getByRole('link')).toHaveAttribute(
      'href',
      '/drill/run?scope=flagged&size=10',
    );
    fireEvent.click(tab(/^New/));
    expect(within(screen.getByTestId('set-new')).getByRole('link')).toHaveAttribute(
      'href',
      '/drill/run?scope=new&size=10',
    );
    // Only one view at a time.
    expect(screen.queryByTestId('set-missed')).toBeNull();
    expect(screen.queryAllByTestId('practise-world')).toHaveLength(0);
  });

  it('keeps an empty set visible with what would fill it, but not as a link', () => {
    renderLearn();
    fireEvent.click(tab(/^Flagged/));
    const flagged = screen.getByTestId('set-flagged');
    expect(within(flagged).getByText('Tap the flag on any question to add it')).toBeInTheDocument();
    expect(within(flagged).queryByRole('link')).toBeNull();
    fireEvent.click(tab(/^Missed/));
    expect(within(screen.getByTestId('set-nemesis')).queryByRole('link')).toBeNull();
    expect(within(screen.getByTestId('set-missed')).queryByRole('link')).toBeNull();
  });

  it('lists a question that is missed, a nemesis and flagged under each of those', () => {
    const deck = activeDeck('BW');
    useAppStore.setState({
      progress: { [deck[0]!.id]: entry({ seen: 5, wrong: 5, flagged: true }) },
    });
    renderLearn();
    fireEvent.click(tab(/^Missed/));
    expect(within(screen.getByTestId('set-missed')).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByTestId('set-nemesis')).getByText('1')).toBeInTheDocument();
    fireEvent.click(tab(/^Flagged/));
    expect(within(screen.getByTestId('set-flagged')).getByText('1')).toBeInTheDocument();
  });

  it('keeps the whole-deck set with the topics, not among the weak spots', () => {
    renderLearn();
    expect(screen.getByTestId('set-all')).toBeInTheDocument();
    fireEvent.click(tab(/^Missed/));
    expect(screen.queryByTestId('set-all')).toBeNull();
  });

  it('applies the chosen size to every practice link, but not to the review, which matches the dashboard', () => {
    seed(40, 25);
    renderLearn();
    fireEvent.click(screen.getByRole('radio', { name: '20' }));
    expect(screen.getByRole('radio', { name: '20' })).toHaveAttribute('aria-checked', 'true');
    const links = practiceLinks().filter((a) => !a.getAttribute('href')?.includes('scope=due'));
    expect(links.length).toBeGreaterThanOrEqual(3);
    for (const a of links) expect(a.getAttribute('href')).toMatch(/[?&]size=20$/);
    expect(screen.getByRole('link', { name: /Review due questions/ })).toHaveAttribute(
      'href',
      '/drill/run?scope=due&size=10',
    );
  });

  it('a nemesis answered right since leaves Nemesis, so the Missed badge matches the dashboard', () => {
    const deck = activeDeck('BW');
    useAppStore.setState({
      progress: {
        [deck[0]!.id]: entry({ seen: 4, wrong: 3, correct: 1, consecutiveCorrect: 1 }),
        [deck[1]!.id]: entry({ seen: 3, wrong: 3, correct: 0, consecutiveCorrect: 0 }),
      },
    });
    renderLearn();
    // Only the still-missed one: the same count as the dashboard's Missed step.
    expect(tab(/^Missed/)).toHaveTextContent('Missed 1');
    fireEvent.click(tab(/^Missed/));
    expect(within(screen.getByTestId('set-nemesis')).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByTestId('set-missed')).getByText('1')).toBeInTheDocument();
  });

  it('keeps the tab in the URL, so Back from a drill lands on it', () => {
    const router = renderLearn('/worlds#flagged');
    expect(tab(/^Flagged/)).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(tab(/^New/));
    expect(router.state.location.hash).toBe('#new');
    fireEvent.click(tab(/^Topics/));
    expect(router.state.location.hash).toBe('');
  });

  it('moves between tabs with the arrow keys, Home and End, with one Tab stop', () => {
    renderLearn();
    expect(screen.getAllByRole('tab').filter((el) => el.tabIndex === 0)).toHaveLength(1);
    fireEvent.keyDown(tab(/^Topics/), { key: 'ArrowRight' });
    expect(tab(/^Missed/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/^Missed/)).toHaveFocus();
    fireEvent.keyDown(tab(/^Missed/), { key: 'ArrowLeft' });
    expect(tab(/^Topics/)).toHaveAttribute('aria-selected', 'true');
    // Wraps around.
    fireEvent.keyDown(tab(/^Topics/), { key: 'ArrowLeft' });
    expect(tab(/^New/)).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(tab(/^New/), { key: 'Home' });
    expect(tab(/^Topics/)).toHaveFocus();
    fireEvent.keyDown(tab(/^Topics/), { key: 'End' });
    expect(tab(/^New/)).toHaveAttribute('tabindex', '0');
    expect(tab(/^Topics/)).toHaveAttribute('tabindex', '-1');
  });

  it('carries the chosen size to the other tabs, which have no size control of their own', () => {
    useAppStore.setState({ progress: { [activeDeck('BW')[0]!.id]: entry({ seen: 1, wrong: 1 }) } });
    renderLearn();
    fireEvent.click(screen.getByRole('radio', { name: '20' }));
    fireEvent.click(tab(/^Missed/));
    expect(screen.queryByRole('radiogroup', { name: 'Questions per session' })).toBeNull();
    expect(within(screen.getByTestId('set-missed')).getByRole('link')).toHaveAttribute(
      'href',
      '/drill/run?scope=missed&size=20',
    );
    expect(within(screen.getByTestId('set-nemesis')).queryByRole('link')).toBeNull();
    fireEvent.click(tab(/^New/));
    expect(within(screen.getByTestId('set-new')).getByRole('link')).toHaveAttribute(
      'href',
      '/drill/run?scope=new&size=20',
    );
  });

  it('offers the real exam length as a size', () => {
    renderLearn();
    expect(screen.getByRole('radio', { name: '33' })).toBeInTheDocument();
  });
});

const worldRow = (id: string): HTMLElement =>
  screen.getAllByTestId('world-row').find((r) => r.getAttribute('data-world') === id)!;
const worldButton = (id: string): HTMLElement => within(worldRow(id)).getAllByRole('button')[0]!;

describe('Learn — one Topics list', () => {
  it('opens the world holding the next level, and keeps every world in its own place', () => {
    const worlds = worldsOf('BW');
    // Make the recommended level sit in the third world.
    const target = worlds[2]!;
    useAppStore.setState({
      sessions: [],
      progress: Object.fromEntries(
        worlds
          .slice(0, 2)
          .flatMap((w) => w.levels.flatMap((l) => l.questionIds))
          .map((id) => [id, entry({ seen: 2, correct: 2, consecutiveCorrect: 2 })]),
      ),
    });
    renderLearn();
    expect(screen.getByTestId('open-world')).toHaveAttribute('data-world', target.id);
    expect(worldButton(target.id)).toHaveAttribute('aria-expanded', 'true');
    expect(worldButton(worlds[0]!.id)).toHaveAttribute('aria-expanded', 'false');
    const rows = within(screen.getByTestId('topics')).getAllByTestId('world-row');
    expect(rows.map((r) => r.getAttribute('data-world'))).toEqual(worlds.map((w) => w.id));
    expect(screen.queryByTestId('other-topics')).toBeNull();
  });

  it('gives each world its size, levels cleared and ladder, and says Cleared when all are', () => {
    const worlds = worldsOf('BW');
    const first = worlds[0]!;
    useAppStore.setState({
      progress: Object.fromEntries(
        first.levels
          .flatMap((l) => l.questionIds)
          .map((id) => [id, entry({ seen: 2, correct: 2, consecutiveCorrect: 2 })]),
      ),
    });
    renderLearn();
    const size = new Set(first.levels.flatMap((l) => l.questionIds)).size;
    expect(within(worldRow(first.id)).getByTestId('world-total')).toHaveTextContent(`${size} questions · Cleared`);
    expect(
      within(worldRow(first.id)).getByTestId('world-ladder').querySelector('[data-step="mastered"]'),
    ).not.toBeNull();
    const n = worlds[2]!.levels.length;
    expect(within(worldRow(worlds[2]!.id)).getByTestId('world-total')).toHaveTextContent(
      `· 0 of ${n} ${n === 1 ? 'level' : 'levels'} cleared`,
    );
  });

  it('opens a tapped world in place, closes it on a second tap, and remembers the choice across tabs', () => {
    const worlds = worldsOf('BW');
    const router = renderLearn();
    const order = () => screen.getAllByTestId('world-row').map((r) => r.getAttribute('data-world'));
    const before = order();

    fireEvent.click(worldButton(worlds[4]!.id));
    expect(screen.getAllByTestId('open-world')).toHaveLength(1);
    expect(screen.getByTestId('open-world')).toHaveAttribute('data-world', worlds[4]!.id);
    expect(worldButton(worlds[4]!.id)).toHaveAttribute('aria-expanded', 'true');
    // Nothing moved.
    expect(order()).toEqual(before);
    expect(within(worldRow(worlds[4]!.id)).getByText(worlds[4]!.levels[0]!.name)).toBeInTheDocument();
    expect((router.state.location.state as { world: string }).world).toBe(worlds[4]!.id);

    fireEvent.click(screen.getByRole('tab', { name: /^Missed/ }));
    fireEvent.click(screen.getByRole('tab', { name: /^Topics/ }));
    expect(screen.getByTestId('open-world')).toHaveAttribute('data-world', worlds[4]!.id);

    fireEvent.click(worldButton(worlds[4]!.id));
    expect(screen.queryByTestId('open-world')).toBeNull();
    expect(worldButton(worlds[4]!.id)).toHaveAttribute('aria-expanded', 'false');
  });

  it('puts the size on one row at the top of the Practise list, on the Topics tab only', () => {
    renderLearn();
    expect(screen.getAllByRole('radiogroup', { name: 'Questions per session' })).toHaveLength(1);
    const practise = screen.getByTestId('practise');
    const row = screen.getByTestId('size-row');
    expect(within(practise).getAllByRole('listitem')[0]).toBe(row);
    expect(row).toContainElement(screen.getByRole('radiogroup', { name: 'Questions per session' }));
    expect(
      within(row)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual(['10', '20', '33']);
    expect(screen.queryByTestId('size-rail')).toBeNull();
    for (const name of [/^Missed/, /^Flagged/, /^New/]) {
      fireEvent.click(screen.getByRole('tab', { name }));
      expect(screen.queryByTestId('size-row')).toBeNull();
      expect(screen.queryByRole('radiogroup', { name: 'Questions per session' })).toBeNull();
    }
  });

  it('starts at the default size and remembers a choice on this device, across visits', () => {
    renderLearn();
    expect(screen.getByRole('radio', { name: '10' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: '33' }));
    expect(localStorage.getItem('ebt.drillSize')).toBe('33');
    cleanup();
    renderLearn();
    expect(screen.getByRole('radio', { name: '33' })).toHaveAttribute('aria-checked', 'true');
    expect(within(screen.getByTestId('set-all')).getByRole('link')).toHaveAttribute(
      'href',
      '/drill/run?scope=all&size=33',
    );
    // A world other than the one open by default.
    const world = worldsOf('BW')[3]!;
    fireEvent.click(worldButton(world.id));
    expect(screen.getByTestId('practise-world')).toHaveAttribute(
      'href',
      `/drill/run?scope=world&world=${encodeURIComponent(world.id)}&size=33`,
    );
    // Not part of the saved (and synced) settings.
    expect(JSON.stringify(useAppStore.getState().settings)).not.toContain('33');
  });

  it('ignores a stored size that is not one of the choices', () => {
    localStorage.setItem('ebt.drillSize', '7');
    renderLearn();
    expect(screen.getByRole('radio', { name: '10' })).toHaveAttribute('aria-checked', 'true');
    expect(within(screen.getByTestId('set-all')).getByRole('link')).toHaveAttribute(
      'href',
      '/drill/run?scope=all&size=10',
    );
  });

  it('is a radio group with one Tab stop; arrows move the choice, mirrored right-to-left', () => {
    renderLearn();
    const radio = (n: string) => screen.getByRole('radio', { name: n });
    expect(screen.getAllByRole('radio').filter((r) => r.tabIndex === 0)).toEqual([radio('10')]);
    fireEvent.keyDown(radio('10'), { key: 'ArrowRight' });
    expect(radio('20')).toHaveAttribute('aria-checked', 'true');
    expect(radio('20')).toHaveFocus();
    expect(radio('20')).toHaveAttribute('tabindex', '0');
    expect(radio('10')).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(radio('20'), { key: 'End' });
    expect(radio('33')).toHaveAttribute('aria-checked', 'true');
    // Wraps around.
    fireEvent.keyDown(radio('33'), { key: 'ArrowRight' });
    expect(radio('10')).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(radio('10'), { key: 'ArrowLeft' });
    expect(radio('33')).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(radio('33'), { key: 'Home' });
    expect(radio('10')).toHaveAttribute('aria-checked', 'true');
    // Under RTL the next segment is to the left.
    document.documentElement.dir = 'rtl';
    try {
      fireEvent.keyDown(radio('10'), { key: 'ArrowLeft' });
      expect(radio('20')).toHaveAttribute('aria-checked', 'true');
      fireEvent.keyDown(radio('20'), { key: 'ArrowRight' });
      expect(radio('10')).toHaveAttribute('aria-checked', 'true');
      fireEvent.keyDown(radio('10'), { key: 'ArrowLeft' });
    } finally {
      document.documentElement.dir = '';
    }
    expect(localStorage.getItem('ebt.drillSize')).toBe('20');
  });

  it('keeps each part of a world row whole, with its dot, so no line ends on "·"', () => {
    renderLearn();
    const total = within(screen.getAllByTestId('world-row')[0]!).getByTestId('world-total');
    const parts = [...total.children];
    expect(parts).toHaveLength(2);
    for (const part of parts) expect(part).toHaveClass('whitespace-nowrap');
    expect(parts[1]!.textContent).toMatch(/^· /);
    expect(screen.getByTestId('learn-seen').textContent).toMatch(/^· /);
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

  it('draws no ring with nothing right, and a ring as long as the share right', () => {
    tile(0, false);
    expect(screen.queryByTestId('level-ring')).toBeNull();
    cleanup();
    const right = Math.ceil(total / 2);
    tile(right, false);
    const C = 2 * Math.PI * 13.25;
    expect(screen.getByTestId('level-ring').getAttribute('stroke-dasharray')).toBe(
      `${((C * right) / total).toFixed(2)} ${C.toFixed(2)}`,
    );
  });

  it('says Cleared when enough are right now', () => {
    tile(total, true);
    expect(screen.getByTestId('level-right')).toHaveTextContent(`Cleared · ${total} questions`);
    expect(screen.getByTestId('level-ring')).toHaveClass('stroke-correct');
  });

  it('names both right steps, mastered first, and leaves out an empty one, while not yet cleared', () => {
    render(
      <MemoryRouter>
        <I18nProvider initialLocale="en">
          <ul>
            <LevelTile
              level={level}
              counts={{ mastered: 4, familiar: 1, learning: total - 5, new: 0 }}
              cleared={false}
              recommended={false}
            />
          </ul>
        </I18nProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('level-right')).toHaveTextContent('4 mastered · 1 right once · 4 more to clear');
  });

  it('says Passed and how many to review when a past run cleared it but fewer are right now', () => {
    tile(3, true);
    expect(screen.getByTestId('level-right')).toHaveTextContent(`3 right once · Passed · ${total - 3} to review`);
    // Passed long ago is not the same as solid now: the ring stays teal.
    expect(screen.getByTestId('level-ring')).toHaveClass('stroke-accent');
  });
});

describe('Learn — names in the interface language', () => {
  it('names worlds and levels in German in the German UI, and Heimat after the state', async () => {
    renderLearn('/worlds', 'de');
    expect(await screen.findByText('Verfassung')).toBeInTheDocument();
    expect(screen.getByText('Föderalismus')).toBeInTheDocument();
    expect(screen.queryByText('Constitution')).toBeNull();
    expect(screen.getAllByText('Baden-Württemberg').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Föderalismus'));
    expect(await screen.findByText('Bund, Länder und Gemeinden')).toBeInTheDocument();
    expect(screen.queryByText('Federation, states and municipalities')).toBeNull();
  });
});
