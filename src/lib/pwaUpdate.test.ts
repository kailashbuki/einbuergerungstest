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

  // `window.location` and `router.state.location` both carry the GitHub Pages
  // base path; only `useLocation()` strips it. Missing this made a drill look
  // like a safe screen in the real build.
  it('recognises a study screen with the deploy base path in front', () => {
    expect(isStudyScreen('/einbuergerungstest/drill/run')).toBe(true);
    expect(isStudyScreen('/einbuergerungstest/level/w1-l1')).toBe(true);
    expect(isStudyScreen('/einbuergerungstest/mock')).toBe(true);
    expect(isStudyScreen('/einbuergerungstest/')).toBe(false);
    expect(isStudyScreen('/einbuergerungstest/worlds')).toBe(false);
    expect(appPath('/einbuergerungstest')).toBe('/');
    expect(appPath('/einbuergerungstestx/drill/run')).toBe('/einbuergerungstestx/drill/run');
    expect(appPath('/drill/run', '/')).toBe('/drill/run');
  });

  it('does not reload a drill reached through its full URL path', async () => {
    markUpdateReady();
    expect(applyUpdateIfSafe('/einbuergerungstest/drill/run')).toBe(false);
    expect(applyUpdateIfSafe('/einbuergerungstest/worlds')).toBe(true);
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
