import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyUpdateIfSafe,
  appPath,
  isStudyScreen,
  isUpdatePending,
  markUpdateReady,
  resetPwaUpdateForTests,
} from './pwaUpdate';

let reloads = 0;

beforeEach(() => {
  reloads = 0;
  resetPwaUpdateForTests(() => {
    reloads += 1;
  });
});

describe('when a deployed update reloads the page', () => {
  it('never on a study screen', () => {
    for (const path of ['/level/w1-l1', '/drill/run', '/mock']) expect(isStudyScreen(path)).toBe(true);
    for (const path of ['/', '/worlds', '/settings', '/review/m1', '/onboarding']) {
      expect(isStudyScreen(path)).toBe(false);
    }
  });

  // `window.location` and `router.state.location` carry the deploy's base path
  // when there is one; only `useLocation()` strips it. Missing this once made a
  // drill look like a safe screen in the real build (served under a subpath).
  it('strips a subpath base before deciding, and leaves a root base alone', () => {
    const sub = '/einbuergerungstest/';
    expect(appPath('/einbuergerungstest/drill/run', sub)).toBe('/drill/run');
    expect(appPath('/einbuergerungstest/level/w1-l1', sub)).toBe('/level/w1-l1');
    expect(appPath('/einbuergerungstest/', sub)).toBe('/');
    expect(appPath('/einbuergerungstest', sub)).toBe('/');
    expect(appPath('/einbuergerungstestx/drill/run', sub)).toBe('/einbuergerungstestx/drill/run');
    expect(appPath('/drill/run', '/')).toBe('/drill/run');
    expect(appPath('/', '/')).toBe('/');
  });

  it('does not reload a drill reached through its full URL path', async () => {
    markUpdateReady();
    expect(applyUpdateIfSafe('/drill/run')).toBe(false);
    expect(applyUpdateIfSafe('/worlds')).toBe(true);
    await vi.waitFor(() => expect(reloads).toBe(1));
  });

  it('does nothing until an update is actually ready', async () => {
    expect(applyUpdateIfSafe('/')).toBe(false);
    await vi.waitFor(() => expect(reloads).toBe(0));
  });

  it('waits on a study screen and reloads on arriving somewhere safe', async () => {
    markUpdateReady();
    expect(applyUpdateIfSafe('/level/w1-l1')).toBe(false);
    expect(applyUpdateIfSafe('/drill/run')).toBe(false);
    expect(isUpdatePending()).toBe(true);
    expect(reloads).toBe(0);

    expect(applyUpdateIfSafe('/worlds')).toBe(true);
    await vi.waitFor(() => expect(reloads).toBe(1));
  });

  it('reloads once, not on every later navigation', async () => {
    markUpdateReady();
    applyUpdateIfSafe('/');
    applyUpdateIfSafe('/settings');
    await vi.waitFor(() => expect(reloads).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(reloads).toBe(1);
  });
});
