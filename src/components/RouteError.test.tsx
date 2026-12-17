import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/i18n/useT';
import { CHUNK_RELOAD_KEY, isChunkLoadError, reloadOnceForChunkError, RouteError } from './RouteError';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('isChunkLoadError', () => {
  it('recognises each engine’s failed dynamic import', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/a.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/a.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
  });

  it('leaves ordinary render errors alone', () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
  });
});

describe('reloadOnceForChunkError', () => {
  it('reloads the first time', () => {
    const reload = vi.fn();
    expect(reloadOnceForChunkError(memoryStorage(), reload, 1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not loop: a second failure right after the reload shows the error screen', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    reloadOnceForChunkError(storage, reload, 1_000_000);
    expect(reloadOnceForChunkError(storage, reload, 1_005_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('tries again for a failure long after the last reload (the next deploy)', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    reloadOnceForChunkError(storage, reload, 1_000_000);
    expect(reloadOnceForChunkError(storage, reload, 1_000_000 + 10 * 60_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads without somewhere to remember it did', () => {
    const reload = vi.fn();
    expect(reloadOnceForChunkError(null, reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('RouteError as the router errorElement', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  });

  function Boom(): never {
    throw new Error('render exploded');
  }

  it("shows the app's own localised error screen instead of React Router's developer page", async () => {
    const router = createMemoryRouter([{ path: '/', element: <Boom />, errorElement: <RouteError /> }]);
    render(
      <I18nProvider initialLocale="en">
        <RouterProvider router={router} />
      </I18nProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload the app' })).toBeInTheDocument();
    expect(screen.queryByText(/Hey developer/)).toBeNull();
  });

  it('offers Send feedback with the error and the page filled in', async () => {
    const router = createMemoryRouter([{ path: '/', element: <Boom />, errorElement: <RouteError /> }]);
    render(
      <I18nProvider initialLocale="en">
        <RouterProvider router={router} />
      </I18nProvider>,
    );
    const link = await screen.findByTestId('report-error');
    expect(link).toHaveTextContent('Send feedback');
    const href = link.getAttribute('href') ?? '';
    expect(href.startsWith('mailto:')).toBe(true);
    const params = new URLSearchParams(href.slice(href.indexOf('?') + 1));
    expect(params.get('subject')).toBe('einbt.de – Error report');
    expect(params.get('body')).toContain('Error: Error: render exploded');
    expect(params.get('body')).toContain('Page: /');
  });
});
