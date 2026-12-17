// When to apply a deployed update.
//
// The service worker activates a new build as soon as it has downloaded it
// (`skipWaiting` + `clientsClaim` in vite.config.ts). The page that is already
// open is still running the OLD JavaScript, though, and the old build's lazy
// chunks are gone from both the new precache and the server — so the page has
// to reload to be on the new build at all. What this module decides is *when*.
//
// Never in the middle of studying. A reload during a level, a drill or a mock
// exam throws away the screen the user is looking at — the timer, the question,
// the half-read explanation. So the reload waits for a moment nobody will
// notice: the next navigation to any other screen, or the app going into the
// background. Until then a small prompt offers it, on screens where it is safe.

import { useSyncExternalStore } from 'react';
import { BASE_PATH } from '@/config/paths';
import { waitForPendingWrites } from '@/store';

let pending = false;
let reload: () => void = () => window.location.reload();
const listeners = new Set<() => void>();

/**
 * `pathname` without the deploy's base path. `window.location` and the data
 * router's own `router.state.location` both carry it when it is a subpath (it was `/einbuergerungstest/…`);
 * only `useLocation()` inside the route tree strips it. Accepting both forms
 * here is what keeps a full URL path from looking like "not a study screen".
 */
export function appPath(pathname: string, base: string = BASE_PATH): string {
  const prefix = base.replace(/\/$/, '');
  if (prefix === '' || (pathname !== prefix && !pathname.startsWith(`${prefix}/`))) return pathname;
  return pathname.slice(prefix.length) || '/';
}

/**
 * Screens where a reload would interrupt the user: the level and drill runner
 * and the mock exam. Takes the path with or without the base path.
 */
export function isStudyScreen(fullOrAppPath: string): boolean {
  const pathname = appPath(fullOrAppPath);
  return (
    pathname.startsWith('/level/') || pathname === '/drill/run' || pathname === '/mock' || pathname.startsWith('/mock/')
  );
}

/** Called once the new service worker controls the page. */
export function markUpdateReady(): void {
  if (pending) return;
  pending = true;
  for (const listener of listeners) listener();
}

export function isUpdatePending(): boolean {
  return pending;
}

/**
 * Apply a pending update if `pathname` is a safe place to do it.
 *
 * The reload waits for in-flight store writes first: leaving a level commits
 * its session as the navigation happens, and reloading on that same navigation
 * could otherwise abort the very transaction that records it.
 *
 * @returns true when a reload was started.
 */
export function applyUpdateIfSafe(pathname: string): boolean {
  if (!pending || isStudyScreen(pathname)) return false;
  pending = false;
  void waitForPendingWrites().then(() => reload());
  return true;
}

/** React view of {@link isUpdatePending}, for the "update ready" prompt. */
export function useUpdatePending(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => pending,
    () => false,
  );
}

/** Test seam. */
export function resetPwaUpdateForTests(reloadImpl: () => void = () => {}): void {
  pending = false;
  reload = reloadImpl;
  listeners.clear();
}
