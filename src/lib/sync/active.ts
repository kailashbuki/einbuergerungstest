// Which sync adapter (if any) this page has loaded, readable synchronously and
// without importing Firebase.
//
// The store asks one question of it — "is an account signed in right now?" —
// to decide whether a write is worth queueing in the outbox. That question has
// to be answerable without loading the SDK, because for most users the answer
// is "no" and the SDK is ~200 KB they never need. If no adapter has been loaded
// in this page, nobody can be signed in in it.
//
// Deliberately dependency-free: the store imports this, and the driver (which
// imports the store) is what fills it in.

import type { SyncAdapter } from '@/types';

let loaded: SyncAdapter | null = null;

/** Called by the sync driver once its shared adapter has resolved. */
export function setLoadedSyncAdapter(adapter: SyncAdapter | null): void {
  loaded = adapter;
}

/**
 * True only while a configured adapter reports a signed-in account.
 *
 * Skipping the outbox when this is false loses nothing: every sync cycle pushes
 * the whole local document (see `mutationsFromDoc` in `./cycle.ts`), so work
 * done while signed out reaches the cloud on the first cycle after sign-in. And
 * sign-out clears the queue anyway, because it is not scoped to an account.
 */
export function hasSignedInSyncAccount(): boolean {
  if (loaded === null || !loaded.configured) return false;
  try {
    return loaded.account() !== null;
  } catch {
    return false;
  }
}
