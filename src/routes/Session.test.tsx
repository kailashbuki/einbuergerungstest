// jsdom has no IndexedDB; this installs an in-memory implementation on
// globalThis and must come before anything that opens the database.
import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import Session from './Session';
import { I18nProvider } from '@/i18n/useT';
import { allLevels } from '@/lib/curriculum';
import { closeDb, deleteDb, loadProgressDoc } from '@/lib/db';
import { questionById } from '@/lib/deck';
import { useAppStore } from '@/store';
import { useSessionStore } from '@/store/session';
import type { Level, Question, Settings } from '@/types';

async function freshStore(patch: Partial<Settings> = {}): Promise<void> {
  await closeDb();
  await deleteDb();
  useSessionStore.getState().reset();
  useAppStore.setState({
    hydrated: false,
    settings: {
      state: 'BW',
      uiLocale: 'en',
      translation: 'off',
      alwaysShowTranslation: false,
      mockTranslations: false,
      // Options visible up front keeps these tests about the runner's
      // bookkeeping rather than about the reveal interaction.
      recallFirst: false,
      tts: false,
      ttsAutoplay: false,
      theme: 'system',
      onboarded: true,
      updatedAt: 0,
      ...patch,
    },
    progress: {},
    sessions: [],
    mocks: [],
    practiceDays: {},
    badges: {},
    xp: 0,
  });
  await useAppStore.getState().hydrate();
  useAppStore.setState((s) => ({ settings: { ...s.settings, state: 'BW', ...patch } }));
}

function renderLevel(levelId: string): void {
  render(
    createElement(I18nProvider, {
      initialLocale: 'en',
      children: (
        <MemoryRouter initialEntries={[`/level/${levelId}`]}>
          <Routes>
            <Route path="/level/:levelId" element={<Session />} />
            <Route path="/worlds" element={<p>worlds</p>} />
          </Routes>
        </MemoryRouter>
      ),
    }),
  );
}

/**
 * Same tree as `renderLevel`, but wrapped in `<StrictMode>` and returning the
 * unmount handle — the two things needed to reproduce a remount.
 */
function renderLevelStrict(levelId: string): { unmount: () => void } {
  return render(
    createElement(StrictMode, {
      children: createElement(I18nProvider, {
        initialLocale: 'en',
        children: (
          <MemoryRouter initialEntries={[`/level/${levelId}`]}>
            <Routes>
              <Route path="/level/:levelId" element={<Session />} />
              <Route path="/worlds" element={<p>worlds</p>} />
            </Routes>
          </MemoryRouter>
        ),
      }),
    }),
  );
}

/** The first level of the first world is always unlocked, so no gate interferes. */
function firstLevel(): Level {
  const levels = allLevels('BW');
  const level = levels[0];
  if (level === undefined) throw new Error('curriculum has no levels');
  return level;
}

function questionsOf(level: Level): readonly Question[] {
  return level.questionIds.map((id) => questionById(id)).filter((q): q is Question => q !== undefined);
}

/** Clicks the option button holding the correct answer for the question on screen. */
async function answerCurrent(
  user: ReturnType<typeof userEvent.setup>,
  question: Question,
  correct: boolean,
): Promise<void> {
  const key = correct
    ? question.solution
    : ((['a', 'b', 'c', 'd'] as const).find((k) => k !== question.solution) ?? 'a');
  await user.click(screen.getByText(question.options[key]));
}

beforeEach(async () => {
  await freshStore();
});

describe('answering persists progress', () => {
  it('records a correct answer as correct: 1 and consecutiveCorrect: 1', async () => {
    const level = firstLevel();
    const questions = questionsOf(level);
    const first = questions[0];
    expect(first).toBeDefined();
    if (first === undefined) return;

    const user = userEvent.setup();
    renderLevel(level.id);

    await screen.findByText(first.question);
    await answerCurrent(user, first, true);

    await waitFor(() => {
      const progress = useAppStore.getState().progress[first.id];
      expect(progress).toBeDefined();
      expect(progress?.seen).toBe(1);
      expect(progress?.correct).toBe(1);
      expect(progress?.wrong).toBe(0);
      expect(progress?.consecutiveCorrect).toBe(1);
      // No hint was taken, so the question is still eligible for three stars.
      expect(progress?.hintsUsed).toBe(0);
      // The scheduler has moved it into the future.
      expect(progress?.dueAt ?? 0).toBeGreaterThan(progress?.lastSeen ?? 0);
    });

    // Exactly one answer was recorded — a single tap must not double-count.
    expect(useAppStore.getState().progress[first.id]?.seen).toBe(1);
  });

  it('records a wrong answer without inflating the correct count', async () => {
    const level = firstLevel();
    const first = questionsOf(level)[0];
    expect(first).toBeDefined();
    if (first === undefined) return;

    const user = userEvent.setup();
    renderLevel(level.id);
    await screen.findByText(first.question);
    await answerCurrent(user, first, false);

    await waitFor(() => {
      const progress = useAppStore.getState().progress[first.id];
      expect(progress?.wrong).toBe(1);
      expect(progress?.correct).toBe(0);
      expect(progress?.consecutiveCorrect).toBe(0);
    });
  });
});

describe('quitting mid-session', () => {
  it('records a SessionResult containing only the questions actually answered', async () => {
    const level = firstLevel();
    const questions = questionsOf(level);
    expect(questions.length).toBeGreaterThan(2);
    const first = questions[0];
    const second = questions[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first === undefined || second === undefined) return;

    const user = userEvent.setup();
    renderLevel(level.id);

    await screen.findByText(first.question);
    await answerCurrent(user, first, true);
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await screen.findByText(second.question);
    await answerCurrent(user, second, false);

    // Leaving is a two-step confirmation: an accidental tap must not end a session.
    await user.click(screen.getByRole('button', { name: 'Learn' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Leave this session?' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave' }));

    // "‹ Learn" goes to Learn, as it says, with the answers recorded on the way.
    await screen.findByText('worlds');
    await waitFor(() => {
      expect(useAppStore.getState().sessions.length).toBe(1);
    });

    const result = useAppStore.getState().sessions[0];
    expect(result).toBeDefined();
    if (result === undefined) return;

    // Only the two answered questions — never the unanswered remainder, and
    // never an empty record that would silently lose the user's work.
    expect(result.answers).toHaveLength(2);
    expect(result.total).toBe(2);
    expect(result.correct).toBe(1);
    expect(result.answers.map((a) => a.questionId)).toEqual([first.id, second.id]);
    expect(result.mode).toBe('learn');
    expect(result.levelId).toBe(level.id);
    expect(result.state).toBe('BW');
    expect(result.finishedAt).toBeGreaterThanOrEqual(result.startedAt);

    // Every answer carries its own hint cost and timing.
    for (const answer of result.answers) {
      expect(answer.hintsUsed).toBe(0);
      expect(answer.chosen).not.toBeNull();
    }

    // XP was granted for the one correct answer.
    //
    // This needs its own `waitFor`: the commit awaits `finishSession()` and then
    // `gainXp()`, so the `sessions.length === 1` wait above only proves the first
    // of the two landed. Asserting XP synchronously after it is a race that
    // happens to pass on a fast machine.
    await waitFor(() => {
      expect(useAppStore.getState().xp).toBe(10);
    });
  });

  it('leaves without a record when nothing was answered', async () => {
    const level = firstLevel();
    const first = questionsOf(level)[0];
    expect(first).toBeDefined();
    if (first === undefined) return;

    const user = userEvent.setup();
    renderLevel(level.id);
    await screen.findByText(first.question);

    // Nothing answered, nothing to lose: no question, straight to Learn.
    await user.click(screen.getByRole('button', { name: 'Learn' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // An empty session would only pollute the history and drag the accuracy
    // charts down with a 0/0.
    await screen.findByText('worlds');
    expect(useAppStore.getState().sessions).toHaveLength(0);
  });

  it('keeps going when the confirmation is declined', async () => {
    const level = firstLevel();
    const first = questionsOf(level)[0];
    expect(first).toBeDefined();
    if (first === undefined) return;

    const user = userEvent.setup();
    renderLevel(level.id);
    await screen.findByText(first.question);
    await answerCurrent(user, first, true);

    await user.click(screen.getByRole('button', { name: 'Learn' }));
    await user.click(screen.getByRole('button', { name: 'Keep going' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByText(first.question)).toBeInTheDocument();
    expect(useAppStore.getState().sessions).toHaveLength(0);
  });

  it('ignores number keys and Enter while the leave question is open, and keeps focus in it', async () => {
    const level = firstLevel();
    const [first, second] = questionsOf(level);
    const user = userEvent.setup();
    renderLevel(level.id);
    await screen.findByText(first!.question);
    await answerCurrent(user, first!, true);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText(second!.question);

    await user.click(screen.getByRole('button', { name: 'Learn' }));
    const keep = within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep going' });
    expect(keep).toHaveFocus();
    // A digit would have answered the question behind the dialog.
    await user.keyboard('1');
    expect(useSessionStore.getState().slots[1]?.answered).toBe(false);
    expect(useAppStore.getState().progress[second!.id]).toBeUndefined();
    expect(keep).toHaveFocus();
    // Escape still reaches the dialog.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText(second!.question)).toBeInTheDocument();
  });
});

describe('pausing', () => {
  it('removes the question from the DOM entirely', async () => {
    const level = firstLevel();
    const first = questionsOf(level)[0];
    expect(first).toBeDefined();
    if (first === undefined) return;

    const user = userEvent.setup();
    renderLevel(level.id);
    await screen.findByText(first.question);

    await user.click(screen.getByRole('button', { name: 'Pause' }));
    // A "pause" that leaves the question and its options on screen is not a
    // pause — it is a free look.
    expect(screen.queryByText(first.question)).not.toBeInTheDocument();
    expect(screen.queryByText(first.options[first.solution])).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.getByText(first.question)).toBeInTheDocument();
  });

  it('keeps focus on a control: Resume after pausing, Pause after resuming', async () => {
    const level = firstLevel();
    const first = questionsOf(level)[0]!;
    const user = userEvent.setup();
    renderLevel(level.id);
    await screen.findByText(first.question);

    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveFocus();
    // Pause and Flag are hidden, not removed, so the title does not move.
    expect(screen.getByTestId('session-tools')).toHaveClass('invisible');
    // The bar already says "1 of 10"; the pause screen does not say it again as "1/10".
    expect(screen.getByTestId('paused')).toHaveTextContent(/^Paused\s*Resume$/);

    await user.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toHaveFocus();
    expect(screen.getByTestId('session-tools')).not.toHaveClass('invisible');
  });
});

describe('finishing the queue', () => {
  it('shows the summary and records the full session', async () => {
    const level = firstLevel();
    const questions = questionsOf(level);
    const user = userEvent.setup();
    renderLevel(level.id);

    for (let i = 0; i < questions.length; i += 1) {
      const question = questions[i];
      if (question === undefined) continue;
      await screen.findByText(question.question);
      await answerCurrent(user, question, true);
      const label = i === questions.length - 1 ? 'Finish' : 'Next';
      await user.click(screen.getByRole('button', { name: label }));
    }

    await screen.findByText('Session complete');
    // The level's ladder in counts, the same line as on Learn; no stars.
    expect(screen.getByTestId('summary-right')).toHaveTextContent(`${questions.length} right once`);
    expect(screen.queryByText(/stars? earned/)).toBeNull();
    // A large title over one result card, and one primary way on: the level is
    // cleared, so that is the next level.
    expect(screen.getByRole('heading', { level: 1, name: 'Session complete' })).toHaveClass('text-[34px]');
    expect(screen.getByTestId('summary-card')).toHaveClass('bg-surface-raised', 'rounded-xl');
    expect(primaryAction()).toHaveTextContent('Next level');
    await waitFor(() => {
      expect(useAppStore.getState().sessions).toHaveLength(1);
    });
    const result = useAppStore.getState().sessions[0];
    expect(result?.total).toBe(questions.length);
    expect(result?.correct).toBe(questions.length);
  });
});

describe('the summary counts questions, and only real recalls are right', () => {
  it('a missed question retried right, and one picked after "Show the answer", are both missed', async () => {
    const level = firstLevel();
    const questions = questionsOf(level);
    const [missedThenRetried, copied] = questions;
    if (missedThenRetried === undefined || copied === undefined) throw new Error('short level');
    const user = userEvent.setup();
    renderLevel(level.id);

    // Answer every slot in queue order: the retry ("again in 3") is one more slot.
    let answeredSlots = 0;
    while (!useSessionStore.getState().finished) {
      const slot = useSessionStore.getState().slots[useSessionStore.getState().index];
      const question = slot === undefined ? undefined : questionById(slot.questionId);
      if (slot === undefined || question === undefined) throw new Error('no slot');
      await screen.findByText(question.question);
      if (question.id === copied.id) {
        // All three hints: the last one shows the answer.
        act(() => {
          for (let i = 0; i < 3; i += 1) useSessionStore.getState().useHint();
        });
      }
      const wrongFirstTime = question.id === missedThenRetried.id && !slot.requeue;
      await answerCurrent(user, question, !wrongFirstTime);
      if (wrongFirstTime) act(() => useSessionStore.getState().requeueCurrent());
      answeredSlots += 1;
      const last = useSessionStore.getState().index === useSessionStore.getState().slots.length - 1;
      await user.click(screen.getByRole('button', { name: last ? 'Finish' : 'Next' }));
    }
    expect(answeredSlots).toBe(questions.length + 1);

    await screen.findByText('Session complete');
    const total = questions.length;
    expect(screen.getByText(`${total - 2} of ${total} correct`)).toBeInTheDocument();
    expect(screen.queryByText('Every single one correct.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Practise the 2 you missed' })).toHaveAttribute(
      'href',
      `/drill/run?scope=ids&ids=${missedThenRetried.id},${copied.id}`,
    );
    // The ladder agrees: those two are Missed, the rest right once.
    expect(screen.getByTestId('summary-right')).toHaveTextContent(`${total - 2} right once`);
    await waitFor(() => {
      const progress = useAppStore.getState().progress;
      expect(progress[missedThenRetried.id]?.consecutiveCorrect).toBe(0);
      expect(progress[missedThenRetried.id]?.seen).toBe(2);
      expect(progress[copied.id]?.consecutiveCorrect).toBe(0);
      expect(progress[copied.id]?.wrong).toBe(1);
    });
  });
});

// A reload, a closed tab or a locked phone never unmounts the runner, so
// before the checkpoint none of the commit paths ran and the session vanished.
describe('the page going away mid-session', () => {
  function hidePage(): void {
    window.dispatchEvent(new Event('pagehide'));
  }

  it('records the answers given so far, once, and the finished session replaces it', async () => {
    const level = firstLevel();
    const questions = questionsOf(level);
    const [first, second] = questions;
    if (first === undefined || second === undefined) throw new Error('level too short');
    const user = userEvent.setup();
    renderLevel(level.id);

    await screen.findByText(first.question);
    await answerCurrent(user, first, true);
    hidePage();
    await waitFor(() => expect(useAppStore.getState().sessions).toHaveLength(1));
    const checkpoint = useAppStore.getState().sessions[0];
    expect(checkpoint?.total).toBe(1);
    await waitFor(() => expect(useAppStore.getState().xp).toBeGreaterThan(0));
    const xpAfterCheckpoint = useAppStore.getState().xp;

    // Hiding again with nothing new answered writes nothing new.
    hidePage();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useAppStore.getState().sessions).toHaveLength(1);
    expect(useAppStore.getState().xp).toBe(xpAfterCheckpoint);

    // The user comes back and finishes.
    await user.click(screen.getByRole('button', { name: 'Next' }));
    for (let i = 1; i < questions.length; i += 1) {
      const question = questions[i];
      if (question === undefined) continue;
      await screen.findByText(question.question);
      await answerCurrent(user, question, true);
      const label = i === questions.length - 1 ? 'Finish' : 'Next';
      await user.click(screen.getByRole('button', { name: label }));
    }
    await screen.findByText('Session complete');

    await waitFor(() => expect(useAppStore.getState().sessions[0]?.total).toBe(questions.length));
    expect(useAppStore.getState().sessions).toHaveLength(1);
    expect(useAppStore.getState().sessions[0]?.id).toBe(checkpoint?.id);
    // XP for the whole run, granted once: the checkpoint's share is not repeated.
    await waitFor(() => expect(useAppStore.getState().xp).toBe(xpAfterCheckpoint * questions.length));
    const doc = await loadProgressDoc();
    expect(doc.sessions).toHaveLength(1);
    expect(doc.xp).toBe(xpAfterCheckpoint * questions.length);
  });

  it('records nothing when nothing was answered', async () => {
    const level = firstLevel();
    const first = questionsOf(level)[0];
    if (first === undefined) throw new Error('empty level');
    renderLevel(level.id);
    await screen.findByText(first.question);
    hidePage();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useAppStore.getState().sessions).toHaveLength(0);
  });
});

/**
 * Regression: the runner used to park on "Loading…" forever whenever it was
 * remounted, which in practice meant learn mode was completely unreachable in
 * development.
 *
 * The cause was an asymmetric teardown. `startedKeyRef` guards the queue-building
 * effect so it does not reshuffle the queue on every store write, and a separate
 * cleanup resets the runtime session store on unmount. Those two have to be
 * dropped together: reset the store but keep the ref, and the remounted effect
 * skips itself because the ref still says "this session is already started",
 * leaving `active === false` with nothing to render.
 *
 * StrictMode's development-only mount → unmount → mount is the case that actually
 * shipped, so it is tested directly rather than via a hand-rolled remount alone.
 */
describe('the runner survives a remount', () => {
  it('renders the first question under StrictMode, which mounts twice', async () => {
    const level = firstLevel();
    const first = questionsOf(level)[0];
    if (first === undefined) throw new Error('level has no questions');

    renderLevelStrict(level.id);

    // Before the fix this rejected: the screen held `common.loading` forever.
    expect(await screen.findByText(first.question)).toBeTruthy();
    expect(useSessionStore.getState().active).toBe(true);
  });

  it('rebuilds the session after a real unmount and remount', async () => {
    const level = firstLevel();
    const first = questionsOf(level)[0];
    if (first === undefined) throw new Error('level has no questions');

    const { unmount } = renderLevelStrict(level.id);
    await screen.findByText(first.question);

    unmount();
    // Unmounting must actually drop the runtime session — progress is already
    // persisted by `answer()`, so there is nothing to keep here.
    expect(useSessionStore.getState().active).toBe(false);

    renderLevelStrict(level.id);
    expect(await screen.findByText(first.question)).toBeTruthy();
    expect(useSessionStore.getState().active).toBe(true);
  });
});

describe('the "new questions" drill', () => {
  it('only ever serves questions that have never been answered', async () => {
    const deck = (await import('@/lib/deck')).activeDeck('BW');
    // Everything answered except five questions.
    const unseen = new Set(deck.slice(100, 105).map((q) => q.id));
    useAppStore.setState({
      progress: Object.fromEntries(
        deck
          .filter((q) => !unseen.has(q.id))
          .map((q) => [
            q.id,
            {
              seen: 1,
              correct: 1,
              wrong: 0,
              consecutiveCorrect: 1,
              hintsUsed: 0,
              lastSeen: 1,
              ease: 2.5,
              dueAt: 0,
              flagged: false,
              note: '',
              updatedAt: 1,
            },
          ]),
      ),
    });
    render(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: (
          <MemoryRouter initialEntries={['/drill/run?scope=new&size=10']}>
            <Routes>
              <Route path="/drill/run" element={<Session />} />
            </Routes>
          </MemoryRouter>
        ),
      }),
    );
    await waitFor(() => expect(useSessionStore.getState().slots.length).toBeGreaterThan(0));
    const served = useSessionStore.getState().slots.map((slot) => slot.questionId);
    expect(served).toHaveLength(5);
    for (const id of served) expect(unseen.has(id)).toBe(true);
  });
});

describe('the "missed" drill', () => {
  it('serves exactly the questions whose last answer was wrong', async () => {
    const deck = (await import('@/lib/deck')).activeDeck('BW');
    const base = {
      seen: 1,
      correct: 0,
      wrong: 0,
      consecutiveCorrect: 0,
      hintsUsed: 0,
      lastSeen: 1,
      ease: 2.5,
      dueAt: 0,
      flagged: false,
      note: '',
      updatedAt: 1,
    };
    // Four missed, plus right-once and mastered ones that must stay out.
    const missed = new Set(deck.slice(10, 14).map((q) => q.id));
    useAppStore.setState({
      progress: {
        ...Object.fromEntries(deck.slice(0, 10).map((q) => [q.id, { ...base, correct: 1, consecutiveCorrect: 1 }])),
        ...Object.fromEntries(
          deck.slice(20, 30).map((q) => [q.id, { ...base, seen: 2, correct: 2, consecutiveCorrect: 2 }]),
        ),
        ...Object.fromEntries([...missed].map((id) => [id, { ...base, wrong: 1 }])),
      },
    });
    render(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: (
          <MemoryRouter initialEntries={['/drill/run?scope=missed&size=10']}>
            <Routes>
              <Route path="/drill/run" element={<Session />} />
            </Routes>
          </MemoryRouter>
        ),
      }),
    );
    await waitFor(() => expect(useSessionStore.getState().slots.length).toBeGreaterThan(0));
    const served = useSessionStore.getState().slots.map((slot) => slot.questionId);
    expect(new Set(served)).toEqual(missed);
  });
});

describe('the "world" drill', () => {
  function renderDrill(search: string): void {
    render(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: (
          <MemoryRouter initialEntries={[`/drill/run?${search}`]}>
            <Routes>
              <Route path="/drill/run" element={<Session />} />
            </Routes>
          </MemoryRouter>
        ),
      }),
    );
  }

  it('serves only questions from that world', async () => {
    const { worldsOf } = await import('@/lib/curriculum');
    const world = worldsOf('BW')[1]!;
    const inWorld = new Set(world.levels.flatMap((level) => level.questionIds));
    renderDrill(`scope=world&world=${encodeURIComponent(world.id)}&size=20`);
    await waitFor(() => expect(useSessionStore.getState().slots.length).toBe(20));
    for (const slot of useSessionStore.getState().slots) expect(inWorld.has(slot.questionId)).toBe(true);
  });

  it('serves only never-answered questions from that world for scope=new', async () => {
    const { worldsOf } = await import('@/lib/curriculum');
    const world = worldsOf('BW')[0]!;
    const ids = [...new Set(world.levels.flatMap((level) => level.questionIds))];
    const base = {
      seen: 1,
      correct: 1,
      wrong: 0,
      consecutiveCorrect: 1,
      hintsUsed: 0,
      lastSeen: 1,
      ease: 2.5,
      dueAt: 0,
      flagged: false,
      note: '',
      updatedAt: 1,
    };
    // Everything in the world answered except the last three.
    const unseen = new Set(ids.slice(-3));
    useAppStore.setState({ progress: Object.fromEntries(ids.filter((id) => !unseen.has(id)).map((id) => [id, base])) });
    renderDrill(`scope=new&world=${encodeURIComponent(world.id)}&size=10`);
    await waitFor(() => expect(useSessionStore.getState().slots.length).toBe(3));
    expect(new Set(useSessionStore.getState().slots.map((slot) => slot.questionId))).toEqual(unseen);
  });

  it('falls back to the whole deck for an unknown world rather than an empty drill', async () => {
    renderDrill('scope=world&world=no-such-world&size=10');
    await waitFor(() => expect(useSessionStore.getState().slots.length).toBe(10));
  });

  it('keeps old topic links working: a category drill serves only that topic', async () => {
    const deck = (await import('@/lib/deck')).activeDeck('BW');
    const topic = deck[0]!.category;
    renderDrill(`scope=category&category=${topic}&size=10`);
    await waitFor(() => expect(useSessionStore.getState().slots.length).toBeGreaterThan(0));
    for (const slot of useSessionStore.getState().slots) expect(questionById(slot.questionId)?.category).toBe(topic);
  });
});

describe('no locked levels', () => {
  it('starts a later level straight away, with no lock screen', async () => {
    const [, second] = allLevels('BW');
    renderLevel(second!.id);
    await screen.findByText(questionsOf(second!)[0]!.question);
    expect(screen.queryByRole('button', { name: 'Enter anyway' })).toBeNull();
    expect(screen.queryByText('Locked')).toBeNull();
  });
});

describe('the session bar', () => {
  function renderDrill(path: string): void {
    render(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: (
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/drill/run" element={<Session />} />
              <Route path="/level/:levelId" element={<Session />} />
              <Route path="/worlds" element={<p>worlds</p>} />
            </Routes>
          </MemoryRouter>
        ),
      }),
    );
  }

  const entry = (over: Record<string, number | boolean | string>) => ({
    seen: 1,
    correct: 0,
    wrong: 0,
    consecutiveCorrect: 0,
    hintsUsed: 0,
    lastSeen: 1,
    ease: 2.5,
    dueAt: 0,
    flagged: false,
    note: '',
    updatedAt: 1,
    ...over,
  });

  it('names the level, goes back to Learn through the end-session question, and flags the question', async () => {
    const level = firstLevel();
    const question = questionsOf(level)[0]!;
    const user = userEvent.setup();
    renderDrill(`/level/${level.id}`);
    await screen.findByText(question.question);

    const bar = screen.getByTestId('session-bar');
    expect(within(bar).getByRole('heading', { level: 1 })).toHaveTextContent(level.name);
    // Only the bar is sticky; the question scrolls with the page.
    expect(bar).toHaveClass('sticky');
    expect(screen.getByTestId('question-head').className).not.toMatch(/\bsticky\b/);
    // The name it is spoken by is the name it shows.
    const back = within(bar).getByRole('button', { name: 'Learn' });
    expect(back).toHaveTextContent('Learn');

    // The flag lives in the bar now, once, and flags the question on screen.
    expect(screen.getAllByRole('button', { name: 'Flag this question' })).toHaveLength(1);
    await user.click(within(bar).getByRole('button', { name: 'Flag this question' }));
    await waitFor(() => expect(useAppStore.getState().progress[question.id]?.flagged).toBe(true));

    // The meta line: number and the level the question belongs to.
    expect(screen.getByTestId('question-meta')).toHaveTextContent(`Question ${question.number} · ${level.name}`);

    // Nothing answered yet: it simply goes to Learn.
    await user.click(back);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await screen.findByText('worlds')).toBeInTheDocument();
  });

  it('titles a drill by what it is drawn from', async () => {
    const deck = (await import('@/lib/deck')).activeDeck('BW');
    useAppStore.setState({ progress: { [deck[0]!.id]: entry({ wrong: 1 }) } });
    renderDrill('/drill/run?scope=missed&size=10');
    const bar = await screen.findByTestId('session-bar');
    expect(within(bar).getByRole('heading', { level: 1 })).toHaveTextContent('Missed last time');
  });

  it('titles the due review "Review"', async () => {
    const deck = (await import('@/lib/deck')).activeDeck('BW');
    useAppStore.setState({ progress: { [deck[0]!.id]: entry({ correct: 1, consecutiveCorrect: 1 }) } });
    renderDrill('/drill/run?scope=due&size=10');
    const bar = await screen.findByTestId('session-bar');
    expect(within(bar).getByRole('heading', { level: 1 })).toHaveTextContent(/^Review$/);
  });

  it('steps through right, missed and current, and counts them', async () => {
    const level = firstLevel();
    const [q1, q2] = questionsOf(level);
    const user = userEvent.setup();
    renderDrill(`/level/${level.id}`);
    await screen.findByText(q1!.question);
    await answerCurrent(user, q1!, true);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText(q2!.question);
    await answerCurrent(user, q2!, false);
    const steps = [...screen.getByTestId('session-steps').querySelectorAll('[data-step]')].map((el) =>
      el.getAttribute('data-step'),
    );
    expect(steps.slice(0, 3)).toEqual(['right', 'missed', 'todo']);
    expect(screen.getByTestId('session-tally')).toHaveTextContent('1 right');
    expect(screen.getByTestId('session-tally')).toHaveTextContent('1 missed');
  });
});

describe('mastered questions in a level', () => {
  it('open straight on the question, with no reversal card first', async () => {
    const level = firstLevel();
    const questions = questionsOf(level);
    const now = Date.now();
    useAppStore.setState({
      progress: Object.fromEntries(
        questions.map((q) => [
          q.id,
          {
            seen: 2,
            correct: 2,
            wrong: 0,
            consecutiveCorrect: 2,
            hintsUsed: 0,
            lastSeen: now,
            ease: 2.5,
            dueAt: now + 86_400_000,
            flagged: false,
            note: '',
            updatedAt: now,
          },
        ]),
      ),
    });
    renderLevel(level.id);
    // Whichever question comes first, its four options are on screen as answers.
    await waitFor(() => {
      const shown = questions.find((q) => screen.queryByText(q.question) !== null);
      expect(shown).toBeDefined();
      for (const key of ['a', 'b', 'c', 'd'] as const) {
        expect(screen.getByText(shown!.options[key]).closest('button')).not.toBeNull();
      }
    });
    expect(screen.queryByText('Which question does this fact answer?')).toBeNull();
  });
});

/** Plays a whole level, answering correctly only where `right(i)` says so. */
async function playLevel(
  user: ReturnType<typeof userEvent.setup>,
  questions: readonly Question[],
  right: (i: number) => boolean,
): Promise<void> {
  for (let i = 0; i < questions.length; i += 1) {
    const question = questions[i]!;
    await screen.findByText(question.question);
    await answerCurrent(user, question, right(i));
    const label = i === questions.length - 1 ? 'Finish' : 'Next';
    await user.click(screen.getByRole('button', { name: label }));
  }
  await screen.findByText('Session complete');
}

const primaryAction = (): HTMLElement => {
  const nav = screen.getByRole('navigation', { name: 'What next' });
  const primary = [...nav.querySelectorAll<HTMLElement>('a, button')].filter((el) =>
    el.className.includes('bg-accent'),
  );
  expect(primary).toHaveLength(1);
  return primary[0]!;
};

describe('the session summary', () => {
  it('leads with drilling the misses, not the next level, when the level was not cleared', async () => {
    const level = firstLevel();
    const questions = questionsOf(level);
    const user = userEvent.setup();
    renderLevel(level.id);
    // Two right, the rest wrong: well under the clear mark.
    await playLevel(user, questions, (i) => i < 2);

    const missed = questions.length - 2;
    expect(primaryAction()).toHaveTextContent(`Practise the ${missed} you missed`);
    expect(primaryAction().tagName).toBe('A');
    // The others are the shared secondary buttons, not hand-made links.
    const nav = screen.getByRole('navigation', { name: 'What next' });
    expect(within(nav).getByRole('button', { name: 'Go again' })).toHaveClass('bg-surface-raised', 'border-line');
    expect(within(nav).getByRole('link', { name: 'Next level' })).toHaveClass('bg-surface-raised', 'border-line');
  });

  it('says a drill’s accuracy once', async () => {
    const deck = (await import('@/lib/deck')).activeDeck('BW');
    const ids = deck.slice(0, 3).map((q) => q.id);
    const user = userEvent.setup();
    render(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: (
          <MemoryRouter initialEntries={[`/drill/run?scope=ids&ids=${ids.join(',')}`]}>
            <Routes>
              <Route path="/drill/run" element={<Session />} />
            </Routes>
          </MemoryRouter>
        ),
      }),
    );
    await playLevel(user, deck.slice(0, 3), (i) => i !== 1);
    // Once on the whole screen, not "67% accuracy" and then a bare "67%".
    expect(screen.getByTestId('summary').textContent!.match(/67/g)).toHaveLength(1);
    expect(screen.getByTestId('summary-accuracy')).toHaveTextContent(/^67% accuracy$/);
    expect(primaryAction()).toHaveTextContent('Practise the one you missed');
  });
});

describe('empty and unknown sessions', () => {
  function renderAt(path: string): void {
    render(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: (
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/drill/run" element={<Session />} />
              <Route path="/level/:levelId" element={<Session />} />
            </Routes>
          </MemoryRouter>
        ),
      }),
    );
  }

  it.each([
    ['due', /Nothing is due for review right now/],
    ['missed', /Nothing to fix/],
    ['flagged', /No flagged questions yet/],
    ['nemesis', /No nemesis questions/],
    ['ids&ids=nope', /None of these questions/],
  ])('explains an empty %s drill in its own words', async (scope, message) => {
    renderAt(`/drill/run?scope=${scope}`);
    const empty = await screen.findByTestId('drill-empty');
    expect(empty).toHaveTextContent(message);
    expect(empty).not.toHaveTextContent('Play a level first');
    expect(within(empty).getByRole('link', { name: 'Back to Learn' })).toHaveAttribute('href', '/worlds');
  });

  it('explains an empty "new" drill once every question has been answered', async () => {
    const deck = (await import('@/lib/deck')).activeDeck('BW');
    const seen = { seen: 1, correct: 1, wrong: 0, consecutiveCorrect: 1, hintsUsed: 0, lastSeen: 1, ease: 2.5 };
    useAppStore.setState({
      progress: Object.fromEntries(
        deck.map((q) => [q.id, { ...seen, dueAt: Date.now() + 86_400_000, flagged: false, note: '', updatedAt: 1 }]),
      ),
    });
    renderAt('/drill/run?scope=new');
    expect(await screen.findByTestId('drill-empty')).toHaveTextContent(/answered every question at least once/);
  });

  it('shows a not-found state for an unknown level, with a way back', async () => {
    renderAt('/level/does-not-exist');
    const missing = await screen.findByTestId('level-not-found');
    expect(within(missing).getByRole('heading', { level: 1 })).toHaveTextContent('Level not found');
    expect(missing).not.toHaveTextContent('Nothing due');
    expect(within(missing).getByRole('link', { name: 'Back to Learn' })).toBeInTheDocument();
    expect(document.title).toBe('Level not found · Einbürgerungstest');
  });

  it('titles the browser tab after the level', async () => {
    const level = firstLevel();
    renderAt(`/level/${level.id}`);
    await screen.findByTestId('session-bar');
    expect(document.title).toBe(`${level.name} · Einbürgerungstest`);
  });
});
