// A local write that lands while a sync cycle is running must survive the
// cycle's write-back. The cycle reads local data, pulls, merges and writes the
// merge back; anything answered between that read and that write used to be
// replaced by a merge that never saw it.
//
// The interleaving is forced: `loadProgressDoc` is wrapped so that, once armed,
// the write runs right after the cycle's read returns.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hook = vi.hoisted(() => ({ afterRead: null as (() => Promise<void>) | null }));

vi.mock('@/lib/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...real,
    async loadProgressDoc() {
      const doc = await real.loadProgressDoc();
      const write = hook.afterRead;
      hook.afterRead = null;
      if (write !== null) await write();
      return doc;
    },
  };
});

import type { Mutation, ProgressDoc, SyncAccount, SyncAdapter } from '@/types';
import { closeDb, deleteDb, loadProgressDoc, putQuestionProgress, replaceProgressDoc, saveSettings } from '@/lib/db';
import { DB_VERSION } from '@/lib/db/migrations';
import { defaultProgressDoc, defaultQuestionProgress, defaultSettings } from '@/lib/db/schema';
import { runSyncCycle } from './cycle';

const T0 = 1_700_000_000_000;
const ACCOUNT: SyncAccount = { uid: 'u1', email: 'a@example.com', displayName: 'A' };

function adapterWith(remote: ProgressDoc): SyncAdapter & { pushed: Mutation[][] } {
  const pushed: Mutation[][] = [];
  return {
    name: 'fake',
    configured: true,
    pushed,
    status: () => 'synced',
    account: () => ACCOUNT,
    signIn: () => Promise.resolve(),
    signOut: () => Promise.resolve(),
    pull: () => Promise.resolve(remote),
    push(mutations) {
      pushed.push([...mutations]);
      return Promise.resolve();
    },
    subscribe: () => () => {},
  };
}

const progressOf = (seen: number, at: number) => ({ ...defaultQuestionProgress(at), seen, correct: seen, updatedAt: at });

async function seedLocal(): Promise<void> {
  await replaceProgressDoc(
    {
      ...defaultProgressDoc(DB_VERSION, T0),
      settings: { ...defaultSettings(T0), state: 'BE', onboarded: true },
      progress: { F001: progressOf(3, T0) },
      practiceDays: { '2026-05-01': true },
      xp: 40,
      updatedAt: T0,
    },
    T0,
  );
}

const remote: ProgressDoc = {
  ...defaultProgressDoc(DB_VERSION, T0),
  settings: { ...defaultSettings(T0 - 10), state: 'BE', onboarded: true },
  progress: { F100: progressOf(2, T0 - 5) },
  practiceDays: { '2026-04-30': true },
  xp: 10,
  updatedAt: T0 - 5,
};

beforeEach(async () => {
  hook.afterRead = null;
  await closeDb();
  await deleteDb();
  await seedLocal();
});

afterEach(async () => {
  await closeDb();
});

describe('runSyncCycle with a local write mid-cycle', () => {
  it('keeps an answer given between the local read and the write-back', async () => {
    hook.afterRead = () => putQuestionProgress('F002', progressOf(1, T0 + 100), T0 + 100);
    await runSyncCycle(adapterWith(remote), T0 + 200);

    const stored = await loadProgressDoc();
    expect(stored.progress.F002?.seen).toBe(1);
    // …and everything else survives too: existing local work and the remote's.
    expect(stored.progress.F001?.seen).toBe(3);
    expect(stored.progress.F100?.seen).toBe(2);
    expect(stored.practiceDays).toEqual({ '2026-05-01': true, '2026-04-30': true });
    expect(stored.xp).toBe(40);
  });

  it('keeps a newer answer to a question the merge also touches', async () => {
    hook.afterRead = () => putQuestionProgress('F001', progressOf(4, T0 + 100), T0 + 100);
    await runSyncCycle(adapterWith(remote), T0 + 200);
    expect((await loadProgressDoc()).progress.F001?.seen).toBe(4);
  });

  it('keeps a settings change made mid-cycle', async () => {
    hook.afterRead = async () => {
      await saveSettings({ tts: false }, T0 + 100);
    };
    await runSyncCycle(adapterWith(remote), T0 + 200);
    expect((await loadProgressDoc()).settings.tts).toBe(false);
  });

  it('pushes the merge it actually wrote', async () => {
    hook.afterRead = () => putQuestionProgress('F002', progressOf(1, T0 + 100), T0 + 100);
    const adapter = adapterWith(remote);
    const result = await runSyncCycle(adapter, T0 + 200);
    expect(result.doc?.progress.F002?.seen).toBe(1);
    const ids = adapter.pushed[0]?.map((m) => m.id) ?? [];
    expect(ids).toContain('doc:progress:F002');
  });
});
