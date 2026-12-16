// The app name always goes home; mid-session or mid-exam it asks first. Uses a
// data router like the app's own, since that is what makes the guard work.
import 'fake-indexeddb/auto';

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { Layout } from '@/components/Layout';
import { I18nProvider } from '@/i18n/useT';
import { allLevels } from '@/lib/curriculum';
import { closeDb, deleteDb } from '@/lib/db';
import { questionById } from '@/lib/deck';
import { useAppStore } from '@/store';
import { useSessionStore } from '@/store/session';
import Session from './Session';
import MockExam from './MockExam';
import type { Question } from '@/types';

async function freshStore(): Promise<void> {
  await closeDb();
  await deleteDb();
  sessionStorage.clear();
  useSessionStore.getState().reset();
  useAppStore.setState({ hydrated: false, progress: {}, sessions: [], mocks: [], practiceDays: {}, badges: {}, xp: 0 });
  await useAppStore.getState().hydrate();
  await useAppStore.getState().patchSettings({ state: 'BW', onboarded: true, recallFirst: false, tts: false });
}

beforeEach(freshStore);

function renderApp(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Layout />,
        children: [
          { index: true, element: <p>dashboard</p> },
          { path: 'worlds', element: <p>learn</p> },
          { path: 'level/:levelId', element: <Session /> },
          { path: 'mock', element: <MockExam /> },
          { path: 'review/:id', element: <p>review</p> },
        ],
      },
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

const level = allLevels('BW')[0]!;
const questions = level.questionIds.map((id) => questionById(id)).filter((q): q is Question => q !== undefined);
const home = () => screen.getByRole('link', { name: 'Einbürgerungstest' });
// A session screen has no app header; the bottom nav is the way out.
const dashboardTab = () => screen.getByRole('link', { name: 'Dashboard' });

async function answerFirst(): Promise<void> {
  const q = questions[0]!;
  await screen.findByText(q.question);
  fireEvent.click(screen.getByText(q.options[q.solution]));
}

describe('the app name in the header', () => {
  it('goes to the dashboard from any other screen', async () => {
    const router = renderApp('/worlds');
    fireEvent.click(home());
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByTestId('leave-confirm')).toBeNull();
  });

  it('asks first in the middle of a session, and staying keeps the session', async () => {
    const router = renderApp(`/level/${level.id}`);
    await answerFirst();
    expect(screen.queryByRole('link', { name: 'Einbürgerungstest' })).toBeNull();
    fireEvent.click(dashboardTab());
    expect(await screen.findByRole('alertdialog', { name: 'Leave this session?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep going' }));
    expect(screen.queryByTestId('leave-confirm')).toBeNull();
    expect(router.state.location.pathname).toBe(`/level/${level.id}`);
    expect(useAppStore.getState().sessions).toHaveLength(0);
  });

  it('does not ask when nothing has been answered yet: there is nothing to lose', async () => {
    const router = renderApp(`/level/${level.id}`);
    await screen.findByText(questions[0]!.question);
    fireEvent.click(dashboardTab());
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByTestId('leave-confirm')).toBeNull();
    expect(useAppStore.getState().sessions).toHaveLength(0);
  });

  it('the bar’s “‹ Learn” asks once, records, and lands on Learn without a second question', async () => {
    const router = renderApp(`/level/${level.id}`);
    await answerFirst();
    fireEvent.click(screen.getByTestId('session-back'));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/worlds'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(useAppStore.getState().sessions).toHaveLength(1));
  });

  it('on leaving, goes home and records what was answered, like ending the session', async () => {
    const router = renderApp(`/level/${level.id}`);
    await answerFirst();
    fireEvent.click(dashboardTab());
    fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(() => expect(useAppStore.getState().sessions).toHaveLength(1));
    expect(useAppStore.getState().sessions[0]?.total).toBe(1);
    // The answer itself was saved when it was given, and stays.
    expect(useAppStore.getState().progress[questions[0]!.id]?.seen).toBe(1);
  });

  it('asks in the middle of a mock exam, and leaving keeps the exam to resume', async () => {
    const router = renderApp('/mock');
    fireEvent.click(await screen.findByRole('button', { name: 'Start exam' }));
    await screen.findByRole('button', { name: 'Submit exam' });
    // The exam covers the header, like the real test; the guard still covers
    // the back button and any other way out.
    await router.navigate('/');
    expect(await screen.findByRole('alertdialog', { name: 'Leave the mock exam?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(sessionStorage.getItem('mockExam.inProgress.v1')).not.toBeNull();
  });

  it('does not ask before the mock exam has started', async () => {
    const router = renderApp('/mock');
    await screen.findByRole('button', { name: 'Start exam' });
    fireEvent.click(home());
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('lets the exam’s own submit through to the review without asking', async () => {
    const router = renderApp('/mock');
    fireEvent.click(await screen.findByRole('button', { name: 'Start exam' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Submit exam' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Submit exam' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/review\//));
    expect(screen.queryByTestId('leave-confirm')).toBeNull();
  });
});
