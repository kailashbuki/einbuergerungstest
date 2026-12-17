/**
 * Anonymous visit counting with GoatCounter (https://www.goatcounter.com).
 *
 * No cookies, no local storage, nothing that identifies a person: GoatCounter
 * tells visitors apart by a hash of IP and browser that it rotates every day,
 * so no consent banner is needed. This module sends, per screen viewed, only:
 *
 *   - the screen's path, with ids replaced (`/review/:id`) and the query string
 *     dropped, so nothing about a user's answers or progress leaves the device;
 *   - on the first screen of a visit, the site the visitor came from, if any;
 *   - the screen width and height.
 *
 * GoatCounter derives the country and browser from the request itself.
 *
 * Sent straight to the count endpoint rather than by loading GoatCounter's
 * script: no third-party code runs on the page, and the app's own router says
 * when a screen changes. It counts only on the live site (not in development,
 * previews, forks or the native app), and not for a browser that asks not to
 * be tracked (Global Privacy Control or Do Not Track).
 */

/** The GoatCounter site code: the dashboard is at https://einbt.goatcounter.com. */
export const GOATCOUNTER_CODE = 'einbt';
export const COUNT_URL = `https://${GOATCOUNTER_CODE}.goatcounter.com/count`;

/** The hosts whose visits are counted. */
const LIVE_HOSTS: ReadonlySet<string> = new Set(['einbt.de', 'www.einbt.de']);

export interface Environment {
  readonly production: boolean;
  readonly native: boolean;
  readonly hostname: string;
  readonly doNotTrack?: string | null | undefined;
  readonly globalPrivacyControl?: boolean | undefined;
}

export function shouldCount(env: Environment): boolean {
  if (!env.production || env.native) return false;
  if (!LIVE_HOSTS.has(env.hostname)) return false;
  if (env.globalPrivacyControl === true || env.doNotTrack === '1') return false;
  return true;
}

/**
 * The path as counted: one entry per kind of screen. Route ids that are the
 * user's own (a mock attempt) become `:id`; anything that is not a route of
 * this app is counted as `/not-found` instead of whatever was typed.
 */
export function countedPath(pathname: string): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (/^\/review\/[^/]+$/.test(path)) return '/review/:id';
  // Curriculum level ids are the app's own (w1-l1), not the user's: kept.
  if (/^\/level\/[a-z0-9-]+$/i.test(path)) return path;
  if (['/', '/worlds', '/drill', '/drill/run', '/mock', '/settings', '/onboarding', '/legal'].includes(path)) return path;
  return '/not-found';
}

/** The external site a visit came from, as an origin, or '' if none. */
export function externalReferrer(referrer: string, ownHost: string): string {
  try {
    const url = new URL(referrer);
    return url.hostname === ownHost ? '' : url.origin;
  } catch {
    return '';
  }
}

export function countUrl(o: { path: string; referrer: string; width: number; height: number }): string {
  const params = new URLSearchParams({
    p: o.path,
    s: `${o.width},${o.height}`,
    rnd: Math.random().toString(36).slice(2, 8),
  });
  if (o.referrer) params.set('r', o.referrer);
  return `${COUNT_URL}?${params.toString()}`;
}

let firstView = true;
let lastCounted: string | null = null;

/** Count one view of `pathname` (router-relative), if this visit is counted. */
export function countView(pathname: string, env: Environment): void {
  if (!shouldCount(env)) return;
  const path = countedPath(pathname);
  if (path === lastCounted) return;
  lastCounted = path;
  const url = countUrl({
    path,
    referrer: firstView ? externalReferrer(document.referrer, env.hostname) : '',
    width: window.screen.width,
    height: window.screen.height,
  });
  firstView = false;
  // Fire and forget: offline, or blocked by a content blocker, it simply is not counted.
  try {
    if (!navigator.sendBeacon?.(url)) new Image().src = url;
  } catch {
    /* never let counting break the app */
  }
}

/** For tests: forget the previous view. */
export function resetAnalyticsForTests(): void {
  firstView = true;
  lastCounted = null;
}
