// The application-level entry point for sync. Everything that wants to sync
// calls `syncNow()`; nothing else constructs an adapter.
//
// Two jobs, both of which go wrong if each caller does them itself:
//
//  1. **One adapter for the whole app.** The Firestore adapter holds the auth
//     subscription, the cached account and the live snapshot listeners, so two
//     instances would disagree about whether the user is signed in.
//  2. **One cycle at a time.** Concurrent cycles would both pull, both merge,
//     and race to write the same local document. Overlapping callers share the
//     in-flight promise instead.
//
// `firebase/*` is still only ever reached through the dynamic `import()` below,
// so importing this module does not pull ~200KB of Firebase into the app shell.

import type { SyncAdapter } from '@/types';
import { isFirebaseConfigured } from '@/lib/firebase';
import { getDbInfo } from '@/lib/db';
import { announceLocalWrite } from '@/lib/db/crossTab';
import { useAppStore } from '@/store';
import { setLoadedSyncAdapter } from './active';
import { noopSyncAdapter } from './noop';
import { runSyncCycle, type SyncCycleResult } from './cycle';

const SKIPPED: SyncCycleResult = {
  outcome: 'skipped',
  pulled: false,
  flushed: 0,
  doc: null,
  quarantinedSnapshotId: null,
};

let adapterPromise: Promise<SyncAdapter> | null = null;
let inFlight: Promise<SyncCycleResult> | null = null;

/**
 * The shared adapter: the real Firestore one when configured, otherwise the
 * no-op. Falls back to the no-op rather than throwing if the chunk fails to
 * load, so a flaky network degrades to offline-only instead of breaking the UI.
 */
export function getSyncAdapter(): Promise<SyncAdapter> {
  adapterPromise ??= (async () => {
    if (!isFirebaseConfigured()) return noopSyncAdapter;
    try {
      const { createFirestoreAdapter } = await import('./firestore');
      const adapter = createFirestoreAdapter();
      // Lets the store ask "is anyone signed in?" synchronously; see `./active.ts`.
      setLoadedSyncAdapter(adapter);
      return adapter;
    } catch (err) {
      console.warn('[sync] could not load the Firestore adapter; staying offline-only', err);
      adapterPromise = null; // let a later attempt retry the chunk
      return noopSyncAdapter;
    }
  })();
  return adapterPromise;
}

/**
 * Run one sync pass and refresh the in-memory store from the merged result, so
 * the whole UI (readiness score, heatmap, streak) reflects the other device's
 * work immediately.
 *
 * Safe and cheap to call unconditionally — unconfigured or signed out, it
 * resolves to `'skipped'` without a network round trip. Rejects only when the
 * adapter rejects; queued mutations stay queued in that case.
 */
export function syncNow(): Promise<SyncCycleResult> {
  inFlight ??= (async () => {
    try {
      const adapter = await getSyncAdapter();
      if (!adapter.configured) return SKIPPED;
      const result = await runSyncCycle(adapter);
      // `'account-switched'` replaces the local document wholesale, so it needs
      // the reload at least as badly as `'synced'` does: skipping it would leave
      // the readiness score, heatmap and Bundesland of the *previous* account on
      // screen for the new one — the leak the switch exists to prevent, just via
      // the Zustand cache instead of the database.
      if (result.outcome !== 'skipped') {
        await useAppStore.getState().reloadFromDb();
        // The merge wrote IndexedDB behind every other tab's back.
        announceLocalWrite();
      }
      return result;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/**
 * Same as {@link syncNow} but never rejects — for background triggers (page
 * load, coming back online) that the user did not ask for and must not be
 * interrupted by. Errors are logged; the panel in Settings shows the status.
 */
export async function syncInBackground(): Promise<SyncCycleResult> {
  try {
    return await syncNow();
  } catch (err) {
    console.warn('[sync] background sync failed; will retry on the next trigger', err);
    return SKIPPED;
  }
}

/** The name Firebase Auth gives its IndexedDB persistence database. */
const FIREBASE_AUTH_DB = 'firebaseLocalStorageDb';

/** The object store inside it, and the key prefix a persisted user is stored under. */
const FIREBASE_AUTH_STORE = 'firebaseLocalStorage';
const FIREBASE_AUTH_USER_PREFIX = 'firebase:authUser:';

export interface SyncHistoryProbe {
  /** `meta.syncedUid` — set once a cycle has pushed for some account. */
  readonly syncedUid: () => Promise<string | null>;
  /** Whether Firebase Auth has a signed-in user persisted in this browser. */
  readonly persistedFirebaseUser: () => Promise<boolean>;
}

/**
 * Look for a user Firebase Auth persisted on an earlier visit, WITHOUT loading
 * the SDK. Firebase keeps it in its own IndexedDB database (or, as a fallback,
 * localStorage) under a `firebase:authUser:*` key.
 *
 * Read-only, and careful never to create anything: `indexedDB.open(name)` on a
 * database that does not exist creates an empty one, which Firebase would then
 * open without running its own upgrade — so we only open a database that
 * `indexedDB.databases()` says is already there. Anything unexpected (no
 * `databases()`, a missing store, an exception) answers `true`: the cost of a
 * wrong `true` is the SDK download this function exists to avoid, the cost of a
 * wrong `false` is a signed-in user whose sync silently stops.
 */
export async function hasPersistedFirebaseUser(): Promise<boolean> {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      if (localStorage.key(i)?.startsWith(FIREBASE_AUTH_USER_PREFIX)) return true;
    }
  } catch {
    // localStorage blocked: fall through to IndexedDB.
  }
  try {
    if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return true;
    const databases = await indexedDB.databases();
    if (!databases.some((d) => d.name === FIREBASE_AUTH_DB)) return false;
    return await new Promise<boolean>((resolve) => {
      const request = indexedDB.open(FIREBASE_AUTH_DB);
      request.onerror = () => resolve(true);
      // Should be impossible (we checked it exists), but never let our own
      // open define the schema.
      request.onupgradeneeded = () => {
        request.transaction?.abort();
        resolve(true);
      };
      request.onsuccess = () => {
        const db = request.result;
        try {
          if (!db.objectStoreNames.contains(FIREBASE_AUTH_STORE)) {
            db.close();
            resolve(true);
            return;
          }
          const keys = db.transaction(FIREBASE_AUTH_STORE, 'readonly').objectStore(FIREBASE_AUTH_STORE).getAllKeys();
          keys.onsuccess = () => {
            db.close();
            resolve(keys.result.some((k) => typeof k === 'string' && k.startsWith(FIREBASE_AUTH_USER_PREFIX)));
          };
          keys.onerror = () => {
            db.close();
            resolve(true);
          };
        } catch {
          db.close();
          resolve(true);
        }
      };
    });
  } catch {
    return true;
  }
}

const DEFAULT_PROBE: SyncHistoryProbe = {
  syncedUid: async () => (await getDbInfo()).syncedUid,
  persistedFirebaseUser: hasPersistedFirebaseUser,
};

/**
 * Whether background sync is worth starting on this device at all.
 *
 * Starting it means downloading the Firebase SDK (~210 KB gzipped) just to learn
 * that nobody is signed in — which is the answer for most visitors. So the
 * background triggers only run once there is a reason to think somebody is:
 * the adapter is already loaded (sign-in happened in this page), the document
 * here has been synced for an account, or Firebase persisted a session.
 * Explicit actions — signing in, "Sync now" — never ask this; they always load.
 */
export async function shouldSyncInBackground(probe: SyncHistoryProbe = DEFAULT_PROBE): Promise<boolean> {
  if (!isFirebaseConfigured()) return false;
  if (adapterPromise !== null) return true;
  try {
    if ((await probe.syncedUid()) !== null) return true;
  } catch {
    // An unreadable meta store says nothing either way; ask Firebase's storage.
  }
  return probe.persistedFirebaseUser();
}

/** Test seam: drop the memoised adapter and any in-flight cycle. */
export function resetSyncDriverForTests(): void {
  adapterPromise = null;
  inFlight = null;
  setLoadedSyncAdapter(null);
}
