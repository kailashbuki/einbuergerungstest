import { afterEach, describe, expect, it } from 'vitest';
import { CROSS_TAB_CHANNEL, onOtherTabWrite, resetCrossTabForTests } from './crossTab';

afterEach(() => resetCrossTabForTests());

describe('onOtherTabWrite', () => {
  it("folds a burst of another tab's writes into one reload", async () => {
    let calls = 0;
    const stop = onOtherTabWrite(() => (calls += 1), 30);
    const otherTab = new BroadcastChannel(CROSS_TAB_CHANNEL);
    try {
      otherTab.postMessage({ type: 'changed' });
      otherTab.postMessage({ type: 'changed' });
      otherTab.postMessage({ type: 'changed' });
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(calls).toBe(1);
    } finally {
      otherTab.close();
      stop();
    }
  });

  it('stops listening once unsubscribed', async () => {
    let calls = 0;
    const stop = onOtherTabWrite(() => (calls += 1), 10);
    stop();
    const otherTab = new BroadcastChannel(CROSS_TAB_CHANNEL);
    try {
      otherTab.postMessage({ type: 'changed' });
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(calls).toBe(0);
    } finally {
      otherTab.close();
    }
  });
});
