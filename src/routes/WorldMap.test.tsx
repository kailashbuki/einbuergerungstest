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

  it('keeps a locked level focusable and explains why it is locked, naming the level that opens it', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();

    // With no progress at all, the second level of a world is soft-locked
    // (reason: 'needs-previous') while the first level of every world stays open.
    const nameNode = screen.getByText(WORLD_1_LEVEL_2.name);
    const link = nameNode.closest('a');
    expect(link).not.toBeNull();
    if (link === null) throw new Error('unreachable');

    expect(link).toHaveAttribute('href', expect.stringContaining(`/level/${WORLD_1_LEVEL_2.id}`));

    link.focus();
    expect(document.activeElement).toBe(link);

    // Soft-locked, not a wall: it names the level that opens it.
    expect(within(link).getByTestId('level-right')).toHaveTextContent(`0 of ${WORLD_1_LEVEL_2.questionIds.length} right · clear ${WORLD_1_LEVEL_1.label} first`);
  });

  it('draws each level on the ladder with a tick where it clears, and says how many right it takes', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    await answerCorrect(WORLD_1_LEVEL_1.questionIds, 3);
    renderWorldMap();
    const link = screen.getByText(WORLD_1_LEVEL_1.name).closest('a');
    if (link === null) throw new Error('unreachable');
    const total = WORLD_1_LEVEL_1.questionIds.length;
    const need = Math.ceil(0.7 * total - 1e-9);
    expect(within(link).getByTestId('level-right')).toHaveTextContent(`3 of ${total} right · need ${need} to clear`);
    expect(within(link).getByTestId('ladder-tick').style.insetInlineStart).toBe('70%');
    expect(link.textContent).not.toMatch(/\d+% complete/);
  });

  it('says Cleared instead of a target once the level is cleared', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    await answerCorrect(WORLD_1_LEVEL_1.questionIds, 9);
    renderWorldMap();
    const link = screen.getByText(WORLD_1_LEVEL_1.name).closest('a');
    if (link === null) throw new Error('unreachable');
    expect(within(link).getByTestId('level-right')).toHaveTextContent(`9 of ${WORLD_1_LEVEL_1.questionIds.length} right · Cleared`);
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

  it('unlocks the next level when the previous one reads as cleared by a past run, so the two rows agree', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    // Only 3 right now, but the last run of level 1.1 passed with 10 of 12.
    await answerCorrect(WORLD_1_LEVEL_1.questionIds, 3);
    useAppStore.setState({
      sessions: [
        {
          id: 's1',
          mode: 'learn',
          levelId: WORLD_1_LEVEL_1.id,
          state: 'BW',
          startedAt: 1,
          finishedAt: 2,
          answers: WORLD_1_LEVEL_1.questionIds.map((questionId, i) => ({ questionId, chosen: 'a', correct: i < 10, hintsUsed: 0, ms: 1 })),
          correct: 10,
          total: 12,
        },
      ],
    });
    renderWorldMap();
    const first = screen.getByText(WORLD_1_LEVEL_1.name).closest('a')!;
    expect(within(first).getByTestId('level-right')).toHaveTextContent('Passed · 9 to review');
    const second = screen.getByText(WORLD_1_LEVEL_2.name).closest('a')!;
    expect(within(second).getByTestId('level-right')).toHaveTextContent('need 9 to clear');
  });

  it('opens only the world holding the next level; the others stay folded with their ladder showing', async () => {
    await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
    renderWorldMap();
    const worlds = [...document.querySelectorAll('details')].filter((d) => d.id !== 'practice');
    expect(worlds.filter((d) => d.open)).toHaveLength(1);
    expect(within(worlds.find((d) => d.open)!).getByText(WORLD_1_LEVEL_1.name)).toBeInTheDocument();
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
