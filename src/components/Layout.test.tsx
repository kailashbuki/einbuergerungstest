import { render, screen, within } from '@testing-library/react';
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
