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

describe('no app bar', () => {
  it.each(['/', '/worlds', '/mock', '/review/m1', '/nope'])(
    'on %s has no banner, and Settings is one link away',
    (path) => {
      at(path);
      expect(screen.queryByRole('banner')).toBeNull();
      expect(screen.queryByRole('link', { name: 'Einbürgerungstest' })).toBeNull();
      expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    },
  );

  it.each(['/level/bund-1', '/drill/run', '/settings'])('on %s leaves the gear out', (path) => {
    at(path);
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull();
  });

  it('keeps the skip link first, then the gear, then the page', () => {
    at('/');
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    const gear = screen.getByRole('link', { name: 'Settings' });
    const main = screen.getByRole('main');
    expect(skip).toHaveAttribute('href', '#main-content');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(skip.compareDocumentPosition(gear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(gear.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('bottom nav slots', () => {
  it.each(['/', '/worlds', '/mock'])('on %s names every tab in three slots of one fixed width', (path) => {
    at(path);
    const nav = screen.getByRole('navigation', { name: 'Menu' });
    const slots = within(nav).getAllByTestId('nav-slot');
    expect(slots).toHaveLength(3);
    // The same fixed width whichever tab is current, so nothing moves.
    expect(new Set(slots.map((s) => s.className))).toEqual(new Set(['w-[5.75rem]']));
    for (const name of ['Dashboard', 'Learn', 'Mock exam']) {
      const link = within(nav).getByRole('link', { name });
      expect(within(link).getByText(name)).not.toHaveClass('sr-only');
    }
    // The current tab is a large fill: the deep teal, never the bright text accent.
    const currentTab = within(nav)
      .getAllByRole('link')
      .find((a) => a.getAttribute('aria-current') === 'page')!;
    expect(currentTab).toHaveClass('bg-accent-fill', 'text-accent-fill-fg');
  });

  it('gives Learn its own icon, not the globe of the translation tool', () => {
    at('/');
    const nav = screen.getByRole('navigation', { name: 'Menu' });
    const icons = within(nav)
      .getAllByRole('link')
      .map((a) => a.querySelector('svg')?.innerHTML ?? '');
    expect(new Set(icons).size).toBe(3);
    // The globe is a circle with meridians; the book has none.
    expect(within(nav).getByRole('link', { name: 'Learn' }).querySelector('circle')).toBeNull();
  });
});
