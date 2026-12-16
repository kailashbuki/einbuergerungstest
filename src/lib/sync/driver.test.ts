// The driver's whole job is "one adapter, one cycle at a time, never explode",
// so that is exactly what is asserted here. The Firestore adapter is replaced by
// a fake: the driver is defined against the `SyncAdapter` contract and must not
// care what is behind it.

import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Mutation, ProgressDoc, SyncAccount, SyncAdapter, SyncStatus } from '@/types';
import { closeDb, deleteDb, replaceProgressDoc, setSyncedUid } from '@/lib/db';
import { DB_VERSION } from '@/lib/db/migrations';
import { defaultProgressDoc, defaultSettings } from '@/lib/db/schema';
import { useAppStore } from '@/store';

const T0 = 1_700_000_000_000;
const ACCOUNT: SyncAccount = { uid: 'u1', email: 'a@example.com', displayName: 'A' };

/**
 * `vi.hoisted` because `vi.mock` factories run before the module body: the
 * mocks read this object at call time, so each test can flip `configured` or
 * make the adapter fail without a separate test file per case.
 */
const h = vi.hoisted(() => ({
  configured: true,
  pulls: 0,
  pushes: 0,
  factoryCalls: 0,
  account: null as SyncAccount | null,
  pushError: null as Error | null,
  /** When set, `pull` waits on it, so two cycles can be genuinely in flight at once. */
  gate: null as Promise<void> | null,
}));

vi.mock('@/lib/firebase', () => ({
  isFirebaseConfigured: (): boolean => h.configured,
  getFirebase: (): Promise<null> => Promise.resolve(null),
}));

vi.mock('./firestore', () => ({
  createFirestoreAdapter: (): SyncAdapter => {
    h.factoryCalls += 1;
    return {
      name: 'fake-firestore',
      configured: true,
      status: (): SyncStatus => (h.account === null ? 'signed-out' : 'synced'),
      account: (): SyncAccount | null => h.account,
      signIn: (): Promise<void> => Promise.resolve(),
      signOut: (): Promise<void> => Promise.resolve(),
      async pull(): Promise<ProgressDoc | null> {
        h.pulls += 1;
        if (h.gate !== null) await h.gate;
        return null;
      },
      push(_mutations: readonly Mutation[]): Promise<void> {
        h.pushes += 1;
        return h.pushError === null ? Promise.resolve() : Promise.reject(h.pushError);
      },
      subscribe: () => (): void => {},
    };
  },
}));

const {
  getSyncAdapter,
  hasPersistedFirebaseUser,
  resetSyncDriverForTests,
  shouldSyncInBackground,
  syncInBackground,
  syncNow,
} = await import('./driver');
const { hasSignedInSyncAccount } = await import('./active');

beforeEach(async () => {
  await closeDb();
  await deleteDb();
  resetSyncDriverForTests();
  Object.assign(h, {
    configured: true,
    pulls: 0,
    pushes: 0,
    factoryCalls: 0,
    account: ACCOUNT,
    pushError: null,
    gate: null,
  });
  await replaceProgressDoc(
    { ...defaultProgressDoc(DB_VERSION, T0), settings: { ...defaultSettings(T0), state: 'BW', onboarded: true } },
    T0,
  );
});

afterEach(async () => {
  await closeDb();
});

describe('the sync driver', () => {
  it('never touches Firebase when sync is unconfigured', async () => {
    h.configured = false;

    const adapter = await getSyncAdapter();
    const result = await syncNow();

    expect(adapter.name).toBe('noop');
    expect(h.factoryCalls).toBe(0);
    expect(result.outcome).toBe('skipped');
    expect(h.pulls).toBe(0);
  });

  it('shares one adapter instance across every call site', async () => {
    const a = await getSyncAdapter();
    const b = await getSyncAdapter();

    expect(a).toBe(b);
    // One instance means one auth subscription and one cached account.
    expect(h.factoryCalls).toBe(1);
  });

  it('syncs and refreshes the store from the merged local document', async () => {
    useAppStore.setState({ hydrated: false, settings: { ...useAppStore.getState().settings, state: null } });

    const result = await syncNow();

    expect(result.outcome).toBe('synced');
    expect(h.pushes).toBe(1);
    // reloadFromDb ran, so the UI sees what the cycle wrote.
    expect(useAppStore.getState().hydrated).toBe(true);
    expect(useAppStore.getState().settings.state).toBe('BW');
  });

  // An account switch replaces the local document wholesale, so it needs the
  // reload at least as badly as an ordinary sync does. Reloading only on
  // `'synced'` would leave the previous account's readiness score, heatmap and
  // Bundesland on screen for the new one — the leak the switch exists to
  // prevent, arriving via the Zustand cache instead of the database.
  it('refreshes the store after an account switch too, not just a plain sync', async () => {
    // The document on this device belongs to someone else, so u1 signing in is a
    // switch rather than a first claim.
    const { setSyncedUid } = await import('@/lib/db');
    await setSyncedUid('someone-else');
    // Something of theirs to still be on screen: without a progress row the
    // assertion below would hold against a store that was never reloaded.
    await useAppStore.getState().reloadFromDb();
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 });
    expect(useAppStore.getState().settings.state).toBe('BW');
    expect(useAppStore.getState().progress['F001']).toBeDefined();

    const result = await syncNow();

    expect(result.outcome).toBe('account-switched');
    // Nothing was pushed into u1's account, and nothing of the previous owner's
    // is still being displayed.
    expect(h.pushes).toBe(0);
    expect(useAppStore.getState().settings.state).toBeNull();
    expect(useAppStore.getState().progress).toEqual({});
  });

  it('collapses overlapping calls into a single cycle', async () => {
    // Hold `pull` open so both calls are in flight at the same moment.
    let release!: () => void;
    h.gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = syncNow();
    const second = syncNow();
    expect(first).toBe(second);

    release();
    await first;
    await second;

    // One pull, one push — not two of each racing to write the same document.
    expect(h.pulls).toBe(1);
    expect(h.pushes).toBe(1);
  });

  it('allows a fresh cycle once the previous one settled', async () => {
    await syncNow();
    await syncNow();
    expect(h.pulls).toBe(2);
  });

  it('rejects from syncNow but never from syncInBackground', async () => {
    h.pushError = new Error('boom');

    await expect(syncNow()).rejects.toThrow('boom');
    await expect(syncInBackground()).resolves.toMatchObject({ outcome: 'skipped' });
  });

  it('skips without pushing when nobody is signed in', async () => {
    h.account = null;

    const result = await syncNow();

    expect(result.outcome).toBe('skipped');
    expect(h.pushes).toBe(0);
  });
});

/* ─────────────── when background sync may load the SDK at all ─────────────── */

describe('shouldSyncInBackground', () => {
  const probe = (syncedUid: string | null, persisted: boolean) => ({
    syncedUid: () => Promise.resolve(syncedUid),
    persistedFirebaseUser: () => Promise.resolve(persisted),
  });

  it('stays off for a device that has never signed in, without loading the adapter', async () => {
    await expect(shouldSyncInBackground(probe(null, false))).resolves.toBe(false);
    expect(h.factoryCalls).toBe(0);
  });

  it('turns on once the document here has been synced for an account', async () => {
    await expect(shouldSyncInBackground(probe('u1', false))).resolves.toBe(true);
  });

  it('turns on when Firebase persisted a session, even before any successful cycle', async () => {
    await expect(shouldSyncInBackground(probe(null, true))).resolves.toBe(true);
  });

  it('turns on once the adapter was loaded in this page (a sign-in in Settings)', async () => {
    await getSyncAdapter();
    await expect(shouldSyncInBackground(probe(null, false))).resolves.toBe(true);
  });

  it('stays off when sync is unconfigured, whatever the markers say', async () => {
    h.configured = false;
    await expect(shouldSyncInBackground(probe('u1', true))).resolves.toBe(false);
  });

  it('falls through to the Firebase probe when the meta store cannot be read', async () => {
    const broken = {
      syncedUid: () => Promise.reject(new Error('nope')),
      persistedFirebaseUser: () => Promise.resolve(true),
    };
    await expect(shouldSyncInBackground(broken)).resolves.toBe(true);
  });

  it('reads meta.syncedUid by default', async () => {
    await setSyncedUid('u1');
    await expect(shouldSyncInBackground()).resolves.toBe(true);
  });

  it('exposes the loaded adapter so the store knows when someone is signed in', async () => {
    expect(hasSignedInSyncAccount()).toBe(false);
    await getSyncAdapter();
    expect(hasSignedInSyncAccount()).toBe(true);
    h.account = null;
    expect(hasSignedInSyncAccount()).toBe(false);
  });
});

describe('hasPersistedFirebaseUser', () => {
  afterEach(async () => {
    localStorage.clear();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('firebaseLocalStorageDb');
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  });

  async function seedFirebaseDb(keys: readonly string[]): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('firebaseLocalStorageDb', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('firebaseLocalStorage', { keyPath: 'fbase_key' });
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('firebaseLocalStorage', 'readwrite');
        for (const key of keys) tx.objectStore('firebaseLocalStorage').put({ fbase_key: key, value: {} });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
      };
    });
  }

  async function databaseNames(): Promise<string[]> {
    return (await indexedDB.databases()).map((d) => d.name ?? '');
  }

  it('is false when Firebase never stored anything, and creates no database finding out', async () => {
    await expect(hasPersistedFirebaseUser()).resolves.toBe(false);
    expect(await databaseNames()).not.toContain('firebaseLocalStorageDb');
  });

  it('is false for a Firebase database with no signed-in user in it', async () => {
    await seedFirebaseDb(['firebase:persistence:check']);
    await expect(hasPersistedFirebaseUser()).resolves.toBe(false);
  });

  it('is true for a persisted user in IndexedDB', async () => {
    await seedFirebaseDb(['firebase:authUser:KEY:[DEFAULT]']);
    await expect(hasPersistedFirebaseUser()).resolves.toBe(true);
  });

  it('is true for a persisted user in localStorage', async () => {
    localStorage.setItem('firebase:authUser:KEY:[DEFAULT]', '{}');
    await expect(hasPersistedFirebaseUser()).resolves.toBe(true);
  });
});
