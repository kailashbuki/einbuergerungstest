import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { Layout } from './Layout';
import { I18nProvider } from '@/i18n/useT';

function at(path: string): void {
  const router = createMemoryRouter(
    [{ path: '*', element: <Layout />, children: [{ path: '*', element: <p>page</p> }] }],
    {
      initialEntries: [path],
    },
  );
  render(
    <I18nProvider initialLocale="en">
      <RouterProvider router={router} />
    </I18nProvider>,
  );
}

const current = (): string[] =>
  within(screen.getByRole('navigation', { name: 'Menu' }))
    .getAllByRole('link')
    .filter((a) => a.getAttribute('aria-current') === 'page')
    .map((a) => a.getAttribute('href') ?? '');

describe('bottom nav', () => {
  it.each([
    ['/', '/'],
    ['/worlds', '/worlds'],
    ['/level/bund-1', '/worlds'],
    ['/drill/run?scope=new', '/worlds'],
    ['/mock', '/mock'],
    ['/review/m1', '/mock'],
  ])('on %s marks %s as the current tab, for eyes and screen readers alike', (path, tab) => {
    at(path);
    expect(current()).toEqual([tab]);
  });

  it('marks no tab on Settings or a made-up path', () => {
    at('/settings');
    expect(current()).toEqual([]);
  });

  it('does not treat /drillx as part of Learn', () => {
    at('/drillx');
    expect(current()).toEqual([]);
  });
});

describe('route changes', () => {
  function app(path: string) {
    const page = (name: string) => <h1>{name}</h1>;
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <Layout />,
          children: [
            { index: true, element: page('Today') },
            { path: 'worlds', element: page('Learn') },
            { path: 'mock', element: page('Mock exam') },
            { path: 'settings', element: page('Settings') },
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

  it('names each screen in the document title, in the interface language', async () => {
    const router = app('/worlds');
    expect(document.title).toBe('Learn · Einbürgerungstest');
    await act(() => router.navigate('/mock'));
    expect(document.title).toBe('Mock exam · Einbürgerungstest');
    await act(() => router.navigate('/settings'));
    expect(document.title).toBe('Settings · Einbürgerungstest');
    await act(() => router.navigate('/'));
    expect(document.title).toBe('Dashboard · Einbürgerungstest');
  });

  it('moves focus to the new page’s heading after a navigation, but not on first load', async () => {
    const router = app('/');
    const learnTab = screen.getByRole('link', { name: 'Learn' });
    learnTab.focus();
    // First load: focus is left alone.
    await new Promise((r) => setTimeout(r, 50));
    expect(learnTab).toHaveFocus();

    fireEvent.click(learnTab);
    await waitFor(() => expect(router.state.location.pathname).toBe('/worlds'));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Learn' })).toHaveFocus());
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('tabindex', '-1');
  });

  it('leaves focus to a #hash target', async () => {
    const router = app('/');
    const learnTab = screen.getByRole('link', { name: 'Learn' });
    learnTab.focus();
    await act(() => router.navigate('/worlds#practice'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();
    expect(learnTab).toHaveFocus();
  });
});
