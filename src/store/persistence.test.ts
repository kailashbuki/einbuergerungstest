// What the store does when IndexedDB lets it down, and when a second tab writes
// the same records. Each of these used to lose work without telling anyone:
//
//  - the database will not open  -> the wizard waited forever on rejected writes
//  - a write is refused (quota)   -> the answer vanished on reload, silently
//  - two tabs answer              -> the later tab overwrote the earlier's answers
//  - a session is saved twice     -> it showed up twice in the history
//  - signed out                   -> every answer grew the sync outbox, forever
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const faults = vi.hoisted(() => ({
  openFails: false,
  writeFails: false,
  /** Delay every session write by this long, so a write is reliably still in flight. */
  slowSessionMs: 0,
}));

vi.mock('@/lib/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/db')>();
  const quota = (): never => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  };
  return {
    ...real,
    async openDb() {
      if (faults.openFails) throw new DOMException('blocked', 'InvalidStateError');
      return real.openDb();
    },
    async saveSettings(...args: Parameters<typeof real.saveSettings>) {
      if (faults.openFails || faults.writeFails) quota();
      return real.saveSettings(...args);
    },
    async updateQuestionProgress(...args: Parameters<typeof real.updateQuestionProgress>) {
      if (faults.openFails || faults.writeFails) quota();
      return real.updateQuestionProgress(...args);
    },
    async markPracticeDay(...args: Parameters<typeof real.markPracticeDay>) {
      if (faults.openFails || faults.writeFails) quota();
      return real.markPracticeDay(...args);
    },
    async appendSession(...args: Parameters<typeof real.appendSession>) {
      if (faults.openFails || faults.writeFails) quota();
      if (faults.slowSessionMs > 0) await new Promise((resolve) => setTimeout(resolve, faults.slowSessionMs));
      return real.appendSession(...args);
    },
  };
});

import { useAppStore } from './index';
import { closeDb, deleteDb, getQuestionProgress, loadProgressDoc, putQuestionProgress } from '@/lib/db';
import { CROSS_TAB_CHANNEL, resetCrossTabForTests } from '@/lib/db/crossTab';
import * as outbox from '@/lib/db/outbox';
import { recordAnswer } from '@/lib/progressModel';
import { setLoadedSyncAdapter } from '@/lib/sync/active';
import type { SessionResult, SyncAdapter } from '@/types';

const INITIAL = useAppStore.getState();

async function freshStore(): Promise<void> {
  await closeDb();
  await deleteDb();
  useAppStore.setState({ ...INITIAL, hydrated: false, persistence: 'ok' }, true);
  await useAppStore.getState().hydrate();
}

beforeEach(async () => {
  faults.openFails = false;
  faults.writeFails = false;
  faults.slowSessionMs = 0;
  setLoadedSyncAdapter(null);
  await freshStore();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('IndexedDB will not open', () => {
  beforeEach(async () => {
    faults.openFails = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    useAppStore.setState({ ...INITIAL, hydrated: false, persistence: 'ok' }, true);
    await useAppStore.getState().hydrate();
  });

  it('hydrates in memory and says so', () => {
    const s = useAppStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.persistence).toBe('unavailable');
  });

  it('still lets onboarding finish: settings change in memory and the action resolves', async () => {
    await expect(useAppStore.getState().patchSettings({ state: 'BW', onboarded: true })).resolves.toBeUndefined();
    expect(useAppStore.getState().settings.state).toBe('BW');
    expect(useAppStore.getState().settings.onboarded).toBe(true);
  });

  it('still counts an answer on screen', async () => {
    const next = await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 });
    expect(next.seen).toBe(1);
    expect(useAppStore.getState().progress['F001']?.correct).toBe(1);
  });
});

describe('a write is refused', () => {
  it('keeps the answer in memory, resolves, and flags the failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    faults.writeFails = true;
    await expect(useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 })).resolves.toBeDefined();
    expect(useAppStore.getState().progress['F001']?.seen).toBe(1);
    expect(useAppStore.getState().persistence).toBe('failed');
  });

  it('stays ok while writes succeed', async () => {
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 });
    await useAppStore.getState().patchSettings({ theme: 'dark' });
    expect(useAppStore.getState().persistence).toBe('ok');
  });
});

describe('two tabs writing the same question', () => {
  // The other tab is simulated by writing IndexedDB directly: this tab's cache
  // never hears about it, exactly like a second window.
  async function otherTabAnswers(id: string, times: number, now: number): Promise<void> {
    let record = (await getQuestionProgress(id)) ?? undefined;
    for (let i = 0; i < times; i++) record = recordAnswer(record, { correct: true, hintsUsed: 0, now: now + i });
    if (record !== undefined) await putQuestionProgress(id, record);
  }

  it("builds the next answer on the stored record, keeping the other tab's answers", async () => {
    const t0 = Date.UTC(2026, 5, 1, 9, 0, 0);
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 }, t0);
    await otherTabAnswers('F001', 2, t0 + 1_000);

    await useAppStore.getState().answer('F001', { correct: false, hintsUsed: 0 }, t0 + 5_000);

    const stored = await getQuestionProgress('F001');
    expect(stored?.seen).toBe(4);
    expect(stored?.correct).toBe(3);
    expect(useAppStore.getState().progress['F001']?.seen).toBe(4);
  });

  it("flagging keeps the other tab's answers and applies the flag this tab asked for", async () => {
    const t0 = Date.UTC(2026, 5, 1, 9, 0, 0);
    await otherTabAnswers('F002', 3, t0);

    await useAppStore.getState().toggleFlag('F002', t0 + 5_000);

    const stored = await getQuestionProgress('F002');
    expect(stored?.seen).toBe(3);
    expect(stored?.flagged).toBe(true);
  });

  it("a note keeps the other tab's answers", async () => {
    const t0 = Date.UTC(2026, 5, 1, 9, 0, 0);
    await otherTabAnswers('F003', 2, t0);
    await useAppStore.getState().setNote('F003', 'eagle', t0 + 5_000);
    const stored = await getQuestionProgress('F003');
    expect(stored?.seen).toBe(2);
    expect(stored?.note).toBe('eagle');
  });

  it('tells other tabs after a write', async () => {
    resetCrossTabForTests();
    const listener = new BroadcastChannel(CROSS_TAB_CHANNEL);
    const heard = new Promise<unknown>((resolve) => {
      listener.onmessage = (event: MessageEvent) => resolve(event.data);
    });
    try {
      await useAppStore.getState().answer('F004', { correct: true, hintsUsed: 0 });
      await expect(heard).resolves.toEqual({ type: 'changed' });
    } finally {
      listener.close();
      resetCrossTabForTests();
    }
  });
});

describe('finishSession is an upsert by id', () => {
  const base: SessionResult = {
    id: 's-1',
    mode: 'drill',
    state: 'BW',
    startedAt: 1_000,
    finishedAt: 2_000,
    answers: [{ questionId: 'F001', chosen: 'a', correct: true, hintsUsed: 0, ms: 900 }],
    correct: 1,
    total: 1,
  };

  it('records a checkpointed then finished session once, keeping the fuller copy', async () => {
    await useAppStore.getState().finishSession(base);
    const fuller: SessionResult = {
      ...base,
      finishedAt: 3_000,
      answers: [...base.answers, { questionId: 'F002', chosen: 'b', correct: false, hintsUsed: 1, ms: 1200 }],
      total: 2,
    };
    await useAppStore.getState().finishSession(fuller);

    expect(useAppStore.getState().sessions).toEqual([fuller]);
    expect((await loadProgressDoc()).sessions).toEqual([fuller]);
  });
});

// An update reload waits on this, so a session committed on the way out is on
// disk before the page goes away.
describe('waitForPendingWrites', () => {
  it('resolves only after a write already under way has landed', async () => {
    const session: SessionResult = {
      id: 's-wait',
      mode: 'drill',
      state: 'BW',
      startedAt: 1_000,
      finishedAt: 2_000,
      answers: [{ questionId: 'F001', chosen: 'a', correct: true, hintsUsed: 0, ms: 900 }],
      correct: 1,
      total: 1,
    };
    const { waitForPendingWrites } = await import('./index');
    faults.slowSessionMs = 100;
    // Like the session runner: fire and forget, then a chained second write.
    // Both writes are slowed before their transaction opens, so nothing but the
    // wait itself can order them ahead of the read below.
    void (async () => {
      await useAppStore.getState().finishSession(session);
      await useAppStore.getState().finishSession({ ...session, id: 's-wait-2', finishedAt: 3_000 });
    })();
    await waitForPendingWrites(0);
    const doc = await loadProgressDoc();
    expect(doc.sessions.map((s) => s.id)).toEqual(['s-wait', 's-wait-2']);
  });
});

describe('the sync outbox', () => {
  it('queues nothing while no account is signed in', async () => {
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 });
    await useAppStore.getState().patchSettings({ theme: 'dark' });
    await useAppStore.getState().gainXp(10);
    expect(await outbox.count()).toBe(0);
  });

  it('queues nothing for an adapter whose account is signed out', async () => {
    setLoadedSyncAdapter({ name: 'fake', configured: true, account: () => null } as unknown as SyncAdapter);
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 });
    expect(await outbox.count()).toBe(0);
  });

  it('queues nothing for an unconfigured adapter, whatever it says about accounts', async () => {
    setLoadedSyncAdapter({
      name: 'fake',
      configured: false,
      account: () => ({ uid: 'u1', email: null, displayName: null }),
    } as unknown as SyncAdapter);
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 });
    expect(await outbox.count()).toBe(0);
  });

  it('queues while signed in', async () => {
    setLoadedSyncAdapter({
      name: 'fake',
      configured: true,
      account: () => ({ uid: 'u1', email: null, displayName: null }),
    } as unknown as SyncAdapter);
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 });
    expect(await outbox.count()).toBeGreaterThan(0);
  });
});
