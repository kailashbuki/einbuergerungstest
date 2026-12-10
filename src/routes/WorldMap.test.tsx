// jsdom has no IndexedDB; this installs an in-memory implementation on
// globalThis and must come before anything that opens the database.
import 'fake-indexeddb/auto';

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/store';
import { closeDb, deleteDb } from '@/lib/db';
import { nextLevel, worldsOf } from '@/lib/curriculum';
import { STATES_BY_CODE } from '@/data/states';
import { I18nProvider } from '@/i18n/useT';
import WorldMap from './WorldMap';

// The first two levels of the first federal world, used throughout as fixed,
// known fixtures rather than magic strings scattered per test.
const WORLD_1_LEVEL_1 = {
  id: 'history-geography-nazi-dictatorship',
  label: '1.1',
  name: 'The Nazi dictatorship',
  questionIds: ['F009', 'F036', 'F015', 'F012', 'F024', 'F031', 'F018', 'F021', 'F027', 'F017', 'F029', 'F001'],
};
const WORLD_1_LEVEL_2 = {
  id: 'history-geography-occupation',
  name: 'Occupation and two German states',
  questionIds: ['F008', 'F044', 'F047', 'F056', 'F061', 'F058', 'F064', 'F049', 'F051', 'F054', 'F005', 'F066'],
};

/** Same reset pattern as `src/store/index.test.ts`: a genuinely empty browser each time. */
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

function renderWorldMap() {
  return render(
    <MemoryRouter>
      <I18nProvider initialLocale="en">
        <WorldMap />
      </I18nProvider>
    </MemoryRouter>,
  );
}

/** Answers `count` of a level's questions correctly, in order. */
async function answerCorrect(questionIds: readonly string[], count: number): Promise<void> {
  for (const id of questionIds.slice(0, count)) {
    await useAppStore.getState().answer(id, { correct: true, hintsUsed: 0 });
  }
}

beforeEach(async () => {
  await freshStore();
});

describe('WorldMap', () => {
  it('renders all 11 worlds for BW, including the Heimat world titled with the state name', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();

    const worlds = worldsOf('BW');
    expect(worlds).toHaveLength(11);
    for (const world of worlds) {
      // The Heimat world's single level shares its name with the world itself
      // (both are the bare state name), so there can legitimately be two
      // matches there; every other world's name is unique on the page.
      expect(screen.getAllByText(world.name).length).toBeGreaterThanOrEqual(1);
    }
    expect(screen.getAllByText(STATES_BY_CODE.BW.name).length).toBeGreaterThanOrEqual(1);
  });

  it('re-derives the Heimat world when the active state switches', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();
    expect(screen.getAllByText('Baden-Württemberg').length).toBeGreaterThanOrEqual(1);

    await act(async () => {
      await useAppStore.getState().switchState('BY');
    });

    expect(screen.queryAllByText('Baden-Württemberg')).toHaveLength(0);
    expect(screen.getAllByText('Bayern').length).toBeGreaterThanOrEqual(1);
  });

  it('locks no level: a later level opens straight away, with no lock or "clear first" text', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();
    const link = screen.getByText(WORLD_1_LEVEL_2.name).closest('a');
    if (link === null) throw new Error('unreachable');
    expect(link).toHaveAttribute('href', `/level/${WORLD_1_LEVEL_2.id}`);
    expect(within(link).getByTestId('level-right')).toHaveTextContent(`0 of ${WORLD_1_LEVEL_2.questionIds.length} right · need 9 to clear`);
    expect(document.body.textContent).not.toMatch(/Locked|first$|Enter anyway/);
  });

  it('draws each level on the ladder with a tick where it clears, and says how many right it takes', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    await answerCorrect(WORLD_1_LEVEL_1.questionIds, 3);
    renderWorldMap();
    const link = screen.getByText(WORLD_1_LEVEL_1.name).closest('a');
    if (link === null) throw new Error('unreachable');
    const total = WORLD_1_LEVEL_1.questionIds.length;
    const need = Math.ceil(0.7 * total - 1e-9);
    expect(within(link).getByTestId('level-right')).toHaveTextContent(`3 right once · need ${need} to clear`);
    expect(within(link).getByTestId('ladder-tick').style.insetInlineStart).toBe('70%');
    expect(link.textContent).not.toMatch(/\d+% complete/);
  });

  it('says Cleared once every question is answered and enough are right', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    await answerCorrect(WORLD_1_LEVEL_1.questionIds, 9);
    for (const id of WORLD_1_LEVEL_1.questionIds.slice(9)) {
      await useAppStore.getState().answer(id, { correct: false, hintsUsed: 0 });
    }
    renderWorldMap();
    const link = screen.getByText(WORLD_1_LEVEL_1.name).closest('a');
    if (link === null) throw new Error('unreachable');
    expect(within(link).getByTestId('level-right')).toHaveTextContent('9 right once · Cleared');
  });

  it('with enough right but some never answered, asks for those instead of saying Cleared', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    await answerCorrect(WORLD_1_LEVEL_1.questionIds, 10);
    renderWorldMap();
    const link = screen.getByText(WORLD_1_LEVEL_1.name).closest('a');
    if (link === null) throw new Error('unreachable');
    expect(within(link).getByTestId('level-right')).toHaveTextContent('10 right once · try the 2 not tried to clear');
  });

  it('gives each world the same ladder figures as Drill, with no percentage', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    await answerCorrect(WORLD_1_LEVEL_2.questionIds, 3);
    renderWorldMap();
    const [first] = screen.getAllByTestId('world-ladder');
    expect(within(first!).getByTestId('ladder-figures').textContent).toMatch(/^0 mastered3 right once0 missed\d+ not tried$/);
  });

  it('keeps each world\'s ladder in its summary, so a collapsed world still shows its progress', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    await answerCorrect(WORLD_1_LEVEL_2.questionIds, 3);
    renderWorldMap();
    const [ladder] = screen.getAllByTestId('world-ladder');
    const summary = ladder!.closest('summary');
    expect(summary).not.toBeNull();
    fireEvent.click(summary!);
    expect(summary!.closest('details')).not.toHaveAttribute('open');
    expect(within(summary!).getByText('right once')).toBeInTheDocument();
  });

  it('opens only the world holding the next level; the others stay folded with their ladder showing', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();
    const worlds = [...document.querySelectorAll('details')].filter((d) => d.id !== 'practice');
    expect(worlds.filter((d) => d.open)).toHaveLength(1);
    expect(within(worlds.find((d) => d.open)!).getByText(WORLD_1_LEVEL_1.name)).toBeInTheDocument();
  });

  it('shows each level\'s question count in its circle, and has no final-test levels', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();
    const first = screen.getByText(WORLD_1_LEVEL_1.name).closest('a')!;
    expect(first.querySelector('[aria-hidden="true"]')).toHaveTextContent(String(WORLD_1_LEVEL_1.questionIds.length));
    expect(within(first).getByText(', 12 questions')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Boss|Final test/);
    expect(document.body.textContent).not.toMatch(/\b1\.1\b/);
  });

  it('counts each of a world\'s questions once, though its final test reuses them', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();
    const world = worldsOf('BW')[0]!;
    const unique = new Set(world.levels.flatMap((level) => level.questionIds)).size;
    const [first] = screen.getAllByTestId('world-ladder');
    expect(within(first!).getByTestId('ladder-figures')).toHaveTextContent(`${unique} not tried`);
  });

  it('gives every world its total number of questions', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();
    const totals = screen.getAllByTestId('world-total').map((el) => el.textContent);
    expect(totals).toEqual(
      worldsOf('BW').map((w) => `${new Set(w.levels.flatMap((l) => l.questionIds)).size} questions`),
    );
    expect(totals[0]).toBe('48 questions');
  });

  it('marks the level that nextLevel returns as recommended', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    // Fully clear the very first level so there is an unambiguous "next" level.
    await answerCorrect(WORLD_1_LEVEL_1.questionIds, WORLD_1_LEVEL_1.questionIds.length);
    renderWorldMap();

    const expected = nextLevel('BW', WORLD_1_LEVEL_1.id);
    expect(expected).toBeDefined();
    expect(expected?.id).toBe(WORLD_1_LEVEL_2.id);

    const recommendedTile = screen.getByText(WORLD_1_LEVEL_2.name).closest('li');
    expect(recommendedTile).not.toBeNull();
    if (recommendedTile === null) throw new Error('unreachable');
    expect(within(recommendedTile).getByText('Next')).toBeInTheDocument();

    const clearedTile = screen.getByText(WORLD_1_LEVEL_1.name).closest('li');
    expect(clearedTile).not.toBeNull();
    if (clearedTile === null) throw new Error('unreachable');
    expect(within(clearedTile).queryByText('Next')).not.toBeInTheDocument();
  });
});
