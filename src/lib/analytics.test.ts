import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COUNT_URL,
  countUrl,
  countView,
  countedPath,
  externalReferrer,
  resetAnalyticsForTests,
  shouldCount,
  type Environment,
} from './analytics';

const LIVE: Environment = { production: true, native: false, hostname: 'einbt.de' };

describe('when a visit is counted', () => {
  it('counts the live site, with or without www', () => {
    expect(shouldCount(LIVE)).toBe(true);
    expect(shouldCount({ ...LIVE, hostname: 'www.einbt.de' })).toBe(true);
  });

  it('never in development, a preview, a fork or the native app', () => {
    expect(shouldCount({ ...LIVE, production: false })).toBe(false);
    expect(shouldCount({ ...LIVE, hostname: 'localhost' })).toBe(false);
    expect(shouldCount({ ...LIVE, hostname: '127.0.0.1' })).toBe(false);
    expect(shouldCount({ ...LIVE, hostname: 'someone.github.io' })).toBe(false);
    expect(shouldCount({ ...LIVE, native: true })).toBe(false);
  });

  it('not for a browser that asks not to be tracked', () => {
    expect(shouldCount({ ...LIVE, globalPrivacyControl: true })).toBe(false);
    expect(shouldCount({ ...LIVE, doNotTrack: '1' })).toBe(false);
    expect(shouldCount({ ...LIVE, doNotTrack: '0', globalPrivacyControl: false })).toBe(true);
  });
});

describe('what is sent', () => {
  it('replaces a mock attempt id and keeps the app’s own screens', () => {
    expect(countedPath('/review/7f3a-91c2')).toBe('/review/:id');
    expect(countedPath('/level/w1-l1')).toBe('/level/w1-l1');
    expect(countedPath('/')).toBe('/');
    expect(countedPath('/settings/')).toBe('/settings');
    expect(countedPath('/drill/run')).toBe('/drill/run');
  });

  it('counts anything else as not-found rather than what was typed', () => {
    expect(countedPath('/my-name@example.com')).toBe('/not-found');
    expect(countedPath('/review/a/b')).toBe('/not-found');
  });

  it('keeps only the origin of an external referrer, and drops our own', () => {
    expect(externalReferrer('https://www.google.com/search?q=einbuergerungstest', 'einbt.de')).toBe(
      'https://www.google.com',
    );
    expect(externalReferrer('https://einbt.de/settings', 'einbt.de')).toBe('');
    expect(externalReferrer('', 'einbt.de')).toBe('');
  });

  it('builds the count request with the path, the screen size, and the referrer only when there is one', () => {
    const url = new URL(countUrl({ path: '/mock', referrer: '', width: 390, height: 844 }));
    expect(`${url.origin}${url.pathname}`).toBe(COUNT_URL);
    expect(url.searchParams.get('p')).toBe('/mock');
    expect(url.searchParams.get('s')).toBe('390,844');
    expect(url.searchParams.has('r')).toBe(false);
    const withRef = new URL(countUrl({ path: '/', referrer: 'https://t.co', width: 1, height: 1 }));
    expect(withRef.searchParams.get('r')).toBe('https://t.co');
  });
});

describe('countView', () => {
  let beacon: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetAnalyticsForTests();
    beacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'sendBeacon');
  });

  it('sends one request per screen change, none when not counted', () => {
    countView('/', LIVE);
    countView('/', LIVE);
    countView('/review/abc', LIVE);
    expect(beacon).toHaveBeenCalledTimes(2);
    expect(new URL(beacon.mock.calls[1]![0] as string).searchParams.get('p')).toBe('/review/:id');
    countView('/mock', { ...LIVE, hostname: 'localhost' });
    expect(beacon).toHaveBeenCalledTimes(2);
  });
});
