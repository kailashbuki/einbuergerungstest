// jsdom has no IndexedDB; this must load before anything that opens the database.
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { I18nProvider } from '@/i18n/useT';
import { useAppStore } from '@/store';
import { closeDb, deleteDb } from '@/lib/db';
import { buildMockPaper, buildMockResult } from '@/lib/mockExam';
import Review, { drillHref, missedQuestionIds } from './Review';
import Session from './Session';
import { federalQuestions, stateQuestions } from '@/lib/deck';
import { outlookFor, readinessScore } from '@/lib/readiness';
import type { QuestionProgress } from '@/types';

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

function TestApp({ mockId }: { readonly mockId: string }): ReactNode {
  return (
    <I18nProvider initialLocale="en">
      <MemoryRouter initialEntries={[`/review/${mockId}`]}>
        <Routes>
          <Route path="/review/:mockId" element={<Review />} />
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
}

beforeEach(async () => {
  await freshStore();
  await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
});

describe('Review', () => {
  it('shows a not-found state for an unknown mockId instead of throwing', () => {
    expect(() => render(<TestApp mockId="does-not-exist" />)).not.toThrow();
    expect(screen.getByText('Page not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the dashboard' })).toBeInTheDocument();
  });

  it('renders a passed result with the correct score and pass mark', async () => {
    const startedAt = Date.UTC(2026, 0, 10, 9, 0, 0);
    const paper = buildMockPaper('BW', startedAt);
    const responses = Object.fromEntries(
      paper.slice(0, 20).map((q, i) => [q.id, { chosen: q.solution, answeredAt: startedAt + i * 1000 }]),
    );
    const result = buildMockResult({
      id: 'mock-abc',
      state: 'BW',
      startedAt,
      finishedAt: startedAt + 30 * 60_000,
      paper,
      responses,
    });
    await useAppStore.getState().finishMock(result);

    render(<TestApp mockId="mock-abc" />);

    expect(await screen.findByText('Passed')).toBeInTheDocument();
    expect(screen.getByText('20 of 33 correct')).toBeInTheDocument();
  });

  it('lets each reviewed question be reported, naming it', async () => {
    const startedAt = Date.UTC(2026, 0, 10, 9, 0, 0);
    const paper = buildMockPaper('BW', startedAt);
    const result = buildMockResult({
      id: 'mock-rep',
      state: 'BW',
      startedAt,
      finishedAt: startedAt + 30 * 60_000,
      paper,
      responses: {},
    });
    await useAppStore.getState().finishMock(result);
    render(<TestApp mockId="mock-rep" />);
    await screen.findByText('Not passed');
    const links = screen.getAllByTestId('report-question');
    expect(links.length).toBeGreaterThan(0);
    fireEvent.click(links[0]!);
    expect(screen.getByRole('dialog', { name: 'Report this question' })).toBeInTheDocument();
  });

  it('filters to wrong-only and skipped-only answers', async () => {
    const startedAt = Date.UTC(2026, 0, 11, 9, 0, 0);
    const paper = buildMockPaper('BW', startedAt);
    // Answer the first 17 correctly (a pass), get the next one deliberately wrong,
    // and leave everything after that untouched (skipped).
    const wrongOption = (['a', 'b', 'c', 'd'] as const).find((k) => k !== paper[17]?.solution);
    const responses: Record<string, { chosen: 'a' | 'b' | 'c' | 'd'; answeredAt: number }> = {};
    paper.slice(0, 17).forEach((q, i) => {
      responses[q.id] = { chosen: q.solution, answeredAt: startedAt + i * 1000 };
    });
    const q17 = paper[17];
    if (q17 !== undefined && wrongOption !== undefined) {
      responses[q17.id] = { chosen: wrongOption, answeredAt: startedAt + 20_000 };
    }
    const result = buildMockResult({
      id: 'mock-filters',
      state: 'BW',
      startedAt,
      finishedAt: startedAt + 40 * 60_000,
      paper,
      responses,
    });
    await useAppStore.getState().finishMock(result);

    render(<TestApp mockId="mock-filters" />);
    await screen.findByText('Passed');

    // All: every question in the paper is listed.
    expect(screen.getAllByText('Your answer:', { exact: false }).length).toBe(33);

    screen.getByRole('button', { name: 'Wrong only 1' }).click();
    await waitFor(() => {
      expect(screen.getAllByText('Your answer:', { exact: false }).length).toBe(1);
    });

    screen.getByRole('button', { name: `Skipped ${paper.length - 18}` }).click();
    await waitFor(() => {
      expect(screen.getAllByText('Your answer:', { exact: false }).length).toBe(paper.length - 18);
    });
  });
});

/** Two right, the third wrong, the rest skipped: a clear fail. */
async function failedMock(id: string) {
  const startedAt = Date.UTC(2026, 0, 12, 9, 0, 0);
  const paper = buildMockPaper('BW', startedAt);
  const responses: Record<string, { chosen: 'a' | 'b' | 'c' | 'd'; answeredAt: number }> = {};
  paper.slice(0, 2).forEach((q, i) => {
    responses[q.id] = { chosen: q.solution, answeredAt: startedAt + i * 1000 };
  });
  const third = paper[2]!;
  responses[third.id] = {
    chosen: (['a', 'b', 'c', 'd'] as const).find((k) => k !== third.solution)!,
    answeredAt: startedAt,
  };
  const result = buildMockResult({ id, state: 'BW', startedAt, finishedAt: startedAt + 20 * 60_000, paper, responses });
  await useAppStore.getState().finishMock(result);
  return { paper, result };
}

/** Every question answered, 20 of them right. */
async function fullyAnsweredMock(id: string) {
  const startedAt = Date.UTC(2026, 0, 13, 9, 0, 0);
  const paper = buildMockPaper('BW', startedAt);
  const responses = Object.fromEntries(
    paper.map((q, i) => [
      q.id,
      {
        chosen: i < 20 ? q.solution : (['a', 'b', 'c', 'd'] as const).find((k) => k !== q.solution)!,
        answeredAt: startedAt,
      },
    ]),
  );
  await useAppStore
    .getState()
    .finishMock(buildMockResult({ id, state: 'BW', startedAt, finishedAt: startedAt + 20 * 60_000, paper, responses }));
}

describe('Review — the score', () => {
  it('says the pass mark and the gap, not that the gap was needed', async () => {
    await failedMock('mock-fail');
    render(<TestApp mockId="mock-fail" />);
    expect(await screen.findByText('Not passed')).toBeInTheDocument();
    expect(screen.getByText('17 needed to pass · 15 short')).toBeInTheDocument();
    expect(screen.queryByText(/You needed/)).toBeNull();
  });

  it('has no floating translations sentence', async () => {
    await useAppStore.getState().patchSettings({ translation: 'en' });
    await failedMock('mock-tr');
    render(<TestApp mockId="mock-tr" />);
    await screen.findByText('Not passed');
    expect(screen.queryByText(/Translations are available/)).toBeNull();
  });
});

describe('Review — German is marked as German', () => {
  it('marks the question, the correct answer, the chosen answer and the explanation lang="de" dir="ltr"', async () => {
    const { paper } = await failedMock('mock-lang');
    render(<TestApp mockId="mock-lang" />);
    await screen.findByText('Not passed');
    const third = paper[2]!;
    const item = screen.getByText(third.question).closest('li')!;
    for (const el of [
      within(item).getByText(third.question),
      within(item).getByText(third.options[third.solution]),
      ...(third.explanation.length > 0 ? [within(item).getByText(third.explanation)] : []),
    ]) {
      expect(el).toHaveAttribute('lang', 'de');
      expect(el).toHaveAttribute('dir', 'ltr');
    }
    // "No answer given" is interface language, not German.
    const skipped = screen.getByText(paper[3]!.question).closest('li')!;
    expect(within(skipped).getByText('No answer given')).not.toHaveAttribute('lang');
  });

  it('shows the question translation as muted text under the German, not in a box', async () => {
    await useAppStore.getState().patchSettings({ translation: 'en' });
    await failedMock('mock-tr-style');
    render(<TestApp mockId="mock-tr-style" />);
    await screen.findByText('Not passed');
    const blocks = await waitFor(() => {
      const found = document.querySelectorAll('[data-translation-locale="en"]');
      expect(found.length).toBeGreaterThan(0);
      return [...found];
    });
    for (const block of blocks) {
      expect(block).toHaveClass('text-fg-muted');
      expect(block.className).not.toMatch(/rounded|bg-surface|p-3/);
    }
  });
});

describe('Review — filters', () => {
  it('counts each filter and says so when one is empty', async () => {
    await fullyAnsweredMock('mock-all');
    render(<TestApp mockId="mock-all" />);
    await screen.findByText('Passed');
    expect(screen.getByRole('button', { name: 'All 33' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Wrong only 13' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skipped 0' }));
    expect(screen.getByRole('status')).toHaveTextContent('You answered every question.');
    expect(screen.queryAllByText('Your answer:', { exact: false })).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'All 33' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says so when there is nothing wrong', async () => {
    const startedAt = Date.UTC(2026, 0, 14, 9, 0, 0);
    const paper = buildMockPaper('BW', startedAt);
    await useAppStore.getState().finishMock(
      buildMockResult({
        id: 'mock-none-wrong',
        state: 'BW',
        startedAt,
        finishedAt: startedAt + 60_000,
        paper,
        responses: {},
      }),
    );
    render(<TestApp mockId="mock-none-wrong" />);
    await screen.findByText('Not passed');
    fireEvent.click(screen.getByRole('button', { name: 'Wrong only 0' }));
    expect(screen.getByRole('status')).toHaveTextContent('No wrong answers in this exam.');
  });
});

describe('Review — drill what you missed', () => {
  it('builds the ids from the answers that were not right, in paper order', () => {
    const answers = [
      { questionId: 'q1', chosen: 'a', correct: true, hintsUsed: 0, ms: 0 },
      { questionId: 'q2', chosen: 'b', correct: false, hintsUsed: 0, ms: 0 },
      { questionId: 'q3', chosen: null, correct: false, hintsUsed: 0, ms: 0 },
    ] as const;
    expect(missedQuestionIds({ answers })).toEqual(['q2', 'q3']);
    expect(drillHref(['q2', 'q3'])).toBe('/drill/run?scope=ids&ids=q2%2Cq3');
  });

  it('links to a drill of exactly those questions, and the drill opens on the first of them', async () => {
    const { paper } = await failedMock('mock-drill');
    render(
      <I18nProvider initialLocale="en">
        <MemoryRouter initialEntries={['/review/mock-drill']}>
          <Routes>
            <Route path="/review/:mockId" element={<Review />} />
            <Route path="/drill/run" element={<Session />} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>,
    );
    const link = await screen.findByRole('link', { name: 'Practise the 31 you got wrong' });
    const ids = new URLSearchParams(link.getAttribute('href')!.split('?')[1]).get('ids')!.split(',');
    expect(ids).toEqual(paper.slice(2).map((q) => q.id));

    fireEvent.click(link);
    expect(await screen.findByRole('heading', { level: 2, name: paper[2]!.question })).toBeInTheDocument();
  });

  it('is not offered after a perfect exam', async () => {
    const startedAt = Date.UTC(2026, 0, 15, 9, 0, 0);
    const paper = buildMockPaper('BW', startedAt);
    const responses = Object.fromEntries(paper.map((q) => [q.id, { chosen: q.solution, answeredAt: startedAt }]));
    await useAppStore.getState().finishMock(
      buildMockResult({
        id: 'mock-perfect',
        state: 'BW',
        startedAt,
        finishedAt: startedAt + 60_000,
        paper,
        responses,
      }),
    );
    render(<TestApp mockId="mock-perfect" />);
    await screen.findByText('Passed');
    expect(screen.queryByRole('link', { name: /Practise the/ })).toBeNull();
  });
});

describe('Review — the thank-you after a passed mock', () => {
  const NOW = Date.now();
  const entry = (): QuestionProgress => ({
    seen: 2,
    correct: 2,
    wrong: 0,
    consecutiveCorrect: 2,
    hintsUsed: 0,
    lastSeen: NOW,
    ease: 2.5,
    dueAt: NOW + 86_400_000,
    flagged: false,
    note: '',
    updatedAt: NOW,
  });
  const allMastered = () =>
    Object.fromEntries([...federalQuestions(), ...stateQuestions('BW')].map((q) => [q.id, entry()]));
  const someMastered = () =>
    Object.fromEntries([...federalQuestions().slice(0, 120), ...stateQuestions('BW')].map((q) => [q.id, entry()]));

  async function finish(id: string, right: number, startedAt: number): Promise<void> {
    const paper = buildMockPaper('BW', startedAt);
    const responses = Object.fromEntries(
      paper.slice(0, right).map((q, i) => [q.id, { chosen: q.solution, answeredAt: startedAt + i * 1000 }]),
    );
    await useAppStore
      .getState()
      .finishMock(buildMockResult({ id, state: 'BW', startedAt, finishedAt: startedAt + 60_000, paper, responses }));
  }

  it('asks once the latest mock passed and the verdict is "Very likely to pass"', async () => {
    expect(outlookFor(readinessScore('BW', allMastered(), NOW).passChance)).toBe('veryLikely');
    useAppStore.setState({ progress: allMastered() });
    await finish('older', 30, NOW - 2 * 86_400_000);
    await finish('latest', 25, NOW - 86_400_000);
    render(<TestApp mockId="latest" />);
    const thanks = screen.getByTestId('support-thanks');
    expect(within(thanks).getByRole('link', { name: /Support this project/ })).toHaveClass('text-gold');
    expect(within(thanks).getByRole('link', { name: /^Support this project\s*\(PayPal\)$/ })).toHaveAttribute(
      'href',
      'https://paypal.me/kailashbuki',
    );
  });

  it('not on an older attempt, a failed one, or while only "Likely to pass"', async () => {
    useAppStore.setState({ progress: allMastered() });
    await finish('older', 30, NOW - 2 * 86_400_000);
    await finish('failed', 10, NOW - 86_400_000);
    const { unmount } = render(<TestApp mockId="older" />);
    expect(screen.queryByTestId('support-thanks')).toBeNull();
    unmount();
    const second = render(<TestApp mockId="failed" />);
    expect(screen.queryByTestId('support-thanks')).toBeNull();
    second.unmount();

    expect(outlookFor(readinessScore('BW', someMastered(), NOW).passChance)).toBe('likely');
    useAppStore.setState({ progress: someMastered() });
    await finish('passed-likely', 25, NOW);
    render(<TestApp mockId="passed-likely" />);
    expect(screen.getByText('Passed')).toBeInTheDocument();
    expect(screen.queryByTestId('support-thanks')).toBeNull();
  });
});
