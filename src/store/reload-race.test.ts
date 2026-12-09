// A reload that read IndexedDB *before* a concurrent local write must not land
// on top of that write. Sync calls `reloadFromDb()` after every cycle, so the
// user can tick a setting or answer a question while that reload is mid-read.
//
// The interleaving is forced, not hoped for: `loadProgressDoc` is wrapped so the
// first read finishes and then waits on a gate the test opens after its write.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const gate = vi.hoisted(() => ({
  hold: null as Promise<void> | null,
  reads: 0,
  /** When set, runs after every read: a write that keeps racing the reload. */
  everyRead: null as (() => Promise<void>) | null,
}));

vi.mock('@/lib/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...real,
    async loadProgressDoc() {
      const doc = await real.loadProgressDoc();
      gate.reads += 1;
      const hold = gate.hold;
      gate.hold = null; // only the first read after arming waits
      if (hold !== null) await hold;
      if (gate.everyRead !== null) await gate.everyRead();
      return doc;
    },
  };
});

import { useAppStore } from './index';
import { closeDb, deleteDb, loadProgressDoc, putQuestionProgress } from '@/lib/db';
import { defaultQuestionProgress } from '@/lib/db/schema';

/** Start a reload whose read completes before `write` runs but whose result lands after it. */
async function reloadAround(write: () => Promise<unknown>): Promise<void> {
  let open!: () => void;
  gate.hold = new Promise<void>((resolve) => (open = resolve));
  const readsBefore = gate.reads;
  const reload = useAppStore.getState().reloadFromDb();
  await vi.waitFor(() => expect(gate.reads).toBe(readsBefore + 1));
  await write();
  open();
  await reload;
}

beforeEach(async () => {
  gate.hold = null;
  gate.everyRead = null;
  await closeDb();
  await deleteDb();
  useAppStore.setState({ hydrated: false, progress: {} });
  await useAppStore.getState().hydrate();
});

describe('reloadFromDb racing a local write', () => {
  it('keeps a settings change made while the reload was reading', async () => {
    await reloadAround(() => useAppStore.getState().patchSettings({ onboarded: true }));
    expect(useAppStore.getState().settings.onboarded).toBe(true);
  });

  it('keeps an answer made while the reload was reading, so the next answer builds on it', async () => {
    await reloadAround(() => useAppStore.getState().answer('q1', { correct: true, hintsUsed: 0 }, 1_000));
    expect(useAppStore.getState().progress.q1?.seen).toBe(1);

    // The damage is on disk, not just on screen: a stale cache makes the next
    // answer start from nothing and overwrite the stored record.
    await useAppStore.getState().answer('q1', { correct: true, hintsUsed: 0 }, 2_000);
    expect((await loadProgressDoc()).progress.q1?.seen).toBe(2);
  });

  it('keeps a second answer on the same day, when no practice day is written', async () => {
    await useAppStore.getState().answer('q1', { correct: true, hintsUsed: 0 }, 1_000);
    await reloadAround(() => useAppStore.getState().answer('q1', { correct: true, hintsUsed: 0 }, 2_000));
    expect(useAppStore.getState().progress.q1?.seen).toBe(2);
  });

  it('keeps a finished session and xp made while the reload was reading', async () => {
    await reloadAround(async () => {
      await useAppStore.getState().gainXp(30);
      await useAppStore.getState().toggleFlag('q2', 1_500);
    });
    expect(useAppStore.getState().xp).toBe(30);
    expect(useAppStore.getState().progress.q2?.flagged).toBe(true);
  });

  it('still applies what another writer put on disk', async () => {
    // Written behind the store's back, as a sync pull does.
    await putQuestionProgress('q9', { ...defaultQuestionProgress(), seen: 4, updatedAt: 5 });
    await reloadAround(() => useAppStore.getState().patchSettings({ tts: false }));
    expect(useAppStore.getState().progress.q9?.seen).toBe(4);
    expect(useAppStore.getState().settings.tts).toBe(false);
  });

  it('keeps the cache when every read overlaps a write, rather than applying a stale one', async () => {
    let n = 0;
    gate.everyRead = async () => {
      n += 1;
      await useAppStore.getState().gainXp(1);
    };
    await useAppStore.getState().reloadFromDb();
    gate.everyRead = null;
    expect(n).toBeGreaterThan(1);
    expect(useAppStore.getState().xp).toBe(n);
  });

  it('settles on the second read when one write overlaps the first', async () => {
    const readsBefore = gate.reads;
    await reloadAround(() => useAppStore.getState().gainXp(5));
    expect(gate.reads - readsBefore).toBe(2);
    expect(useAppStore.getState().xp).toBe(5);
  });
});
