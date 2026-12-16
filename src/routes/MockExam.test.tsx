// jsdom has no IndexedDB; this must load before anything that opens the database.
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { MockResult, StateCode } from '@/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { I18nProvider } from '@/i18n/useT';
import { useAppStore } from '@/store';
import { closeDb, deleteDb } from '@/lib/db';
import MockExam from './MockExam';
import Review from './Review';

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

function TestApp(): ReactNode {
  return (
    <I18nProvider initialLocale="en">
      <MemoryRouter initialEntries={['/mock']}>
        <Routes>
          <Route path="/mock" element={<MockExam />} />
          <Route path="/review/:mockId" element={<Review />} />
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
}

beforeEach(async () => {
  await freshStore();
  sessionStorage.clear();
  await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true });
});

afterEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
});

function pastMock(id: string, correct: number, finishedAt: number, state: StateCode = 'BW'): MockResult {
  return { id, state, startedAt: finishedAt - 60_000, finishedAt, durationMs: 60_000, answers: [], correct, total: 33, passed: correct >= 17 };
}

describe('MockExam intro — recent attempts', () => {
  it('lists the three latest, newest first, with the year, another Bundesland named, and pass in green', () => {
    useAppStore.setState({
      mocks: [
        pastMock('a', 10, new Date(2025, 0, 5).getTime()),
        pastMock('b', 25, new Date(2025, 2, 9).getTime(), 'BY'),
        pastMock('c', 30, new Date(2025, 4, 1).getTime()),
        pastMock('d', 12, new Date(2025, 5, 2).getTime()),
      ],
    });
    render(<TestApp />);
    const list = screen.getByRole('region', { name: 'Recent attempts' });
    const rows = within(list).getAllByRole('link');
    expect(rows.map((a) => a.getAttribute('href'))).toEqual(['/review/d', '/review/c', '/review/b']);
    expect(rows[0]).toHaveTextContent('Jun 2, 2025');
    expect(within(rows[2]!).getByText('Bayern')).toBeInTheDocument();
    expect(within(rows[0]!).queryByText('Baden-Württemberg')).toBeNull();
    expect(within(rows[1]!).getByText('Passed')).toHaveClass('text-correct');
    expect(within(rows[0]!).getByText('Not passed')).toHaveClass('text-wrong');
  });

  it('shows no list before the first attempt', () => {
    render(<TestApp />);
    expect(screen.queryByRole('region', { name: 'Recent attempts' })).toBeNull();
  });
});

describe('MockExam', () => {
  it('starts the exam from the intro and shows no correct/incorrect feedback after answering', async () => {
    render(<TestApp />);

    expect(screen.getByText('Under the same conditions as the official test')).toBeInTheDocument();
    expect(screen.getByText('The questions are in German only, as in the official test.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start exam' }));

    const optionA = await screen.findByRole('button', { name: 'Option A' });
    fireEvent.click(optionA);

    // Selection styling is allowed; correctness styling/text is not, anywhere, during the exam.
    expect(screen.queryByText(/correct answer/i)).not.toBeInTheDocument();
    expect(document.querySelectorAll('[class*="text-correct"], [class*="text-wrong"]')).toHaveLength(0);
    expect(optionA.getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps Arabic translations off by default and only shows them once mockTranslations is enabled', async () => {
    await useAppStore.getState().patchSettings({ translation: 'ar', mockTranslations: false });
    render(<TestApp />);

    fireEvent.click(screen.getByRole('button', { name: 'Start exam' }));
    await screen.findByRole('button', { name: 'Option A' });
    expect(document.querySelector('[data-translation-locale="ar"]')).toBeNull();

    await act(async () => {
      await useAppStore.getState().patchSettings({ mockTranslations: true });
    });

    const block = await waitFor(() => {
      const el = document.querySelector('[data-translation-locale="ar"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(block.getAttribute('dir')).toBe('rtl');
    // The interface stays English/LTR; only the translation subtree flips.
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('submits, persists a MockResult tagged with the active Bundesland, and navigates to review', async () => {
    render(<TestApp />);

    fireEvent.click(screen.getByRole('button', { name: 'Start exam' }));
    await screen.findByRole('button', { name: 'Option A' });

    fireEvent.click(screen.getByRole('button', { name: 'Submit exam' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(useAppStore.getState().mocks).toHaveLength(1);
    });
    const [result] = useAppStore.getState().mocks;
    expect(result?.state).toBe('BW');
    expect(result?.total).toBe(33);

    await screen.findByText('Exam review');
  });

  it('auto-submits once the 60-minute timer reaches zero', async () => {
    const startedAt = Date.UTC(2026, 0, 1, 9, 0, 0);
    // Fake only `Date`, not the timer functions: `finishMock` awaits real
    // IndexedDB completion callbacks scheduled through real `setTimeout`, and
    // mixing that with faked timers is a reliable way to deadlock the test.
    // Leaving `setInterval`/`setTimeout` real means `ExamTimer`'s own 1s tick
    // still fires on the wall clock; we only need to fast-forward what
    // `Date.now()` reports to make that next real tick see an expired timer —
    // exactly the "recompute from fixed timestamps" path a backgrounded tab
    // would hit, without waiting out a real 60 minutes.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(startedAt);
    render(<TestApp />);

    fireEvent.click(screen.getByRole('button', { name: 'Start exam' }));
    await screen.findByRole('button', { name: 'Option A' });

    vi.setSystemTime(startedAt + 60 * 60_000 + 2_000);

    await waitFor(
      () => {
        expect(useAppStore.getState().mocks).toHaveLength(1);
      },
      { timeout: 3_000 },
    );
    expect(useAppStore.getState().mocks[0]?.state).toBe('BW');
  });

  it('resumes an in-progress exam after being unmounted (simulating a backgrounded/reloaded tab)', async () => {
    const first = render(<TestApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Start exam' }));
    const optionA = await screen.findByRole('button', { name: 'Option A' });
    fireEvent.click(optionA);
    expect(optionA.getAttribute('aria-pressed')).toBe('true');
    first.unmount();

    render(<TestApp />);
    // No intro this time — straight back into the same question with the same answer.
    expect(screen.queryByRole('button', { name: 'Start exam' })).not.toBeInTheDocument();
    const resumedOptionA = await screen.findByRole('button', { name: 'Option A' });
    expect(resumedOptionA.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('MockExam — leave without submitting', () => {
  it('drops the attempt after a confirmation, records nothing, and does not resume it', async () => {
    const view = render(<TestApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Start exam' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Option A' }));

    fireEvent.click(screen.getByRole('button', { name: 'Leave exam' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Leave without submitting?' });
    // The safe choice has focus.
    expect(within(dialog).getByRole('button', { name: 'Back to the exam' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back to the exam' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Option A' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Leave exam' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: 'Leave without submitting?' })).getByRole('button', { name: 'Leave exam' }),
    );
    expect(screen.getByRole('button', { name: 'Start exam' })).toBeInTheDocument();
    expect(useAppStore.getState().mocks).toHaveLength(0);
    expect(sessionStorage.length).toBe(0);

    // Coming back starts fresh, not the dropped attempt.
    view.unmount();
    render(<TestApp />);
    expect(screen.getByRole('button', { name: 'Start exam' })).toBeInTheDocument();
  });

  it('keeps the learning progress as it was', async () => {
    const before = useAppStore.getState().progress;
    render(<TestApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Start exam' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Option A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave exam' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave exam' }));
    expect(useAppStore.getState().progress).toBe(before);
    expect(useAppStore.getState().xp).toBe(0);
  });
});
