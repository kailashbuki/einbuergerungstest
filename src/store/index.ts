// The app store — the ONLY write path from the UI to persistence.
//
// Rules this module exists to enforce:
//
//  1. No React component ever calls `src/lib/db/*` directly. Every mutation
//     goes through an action here, which (a) writes to IndexedDB, (b) enqueues
//     an outbox `Mutation` for the sync layer, and (c) updates the in-memory
//     snapshot. Doing those three things in one place is what keeps local state,
//     disk and the sync queue from drifting apart.
//  2. IndexedDB is the source of truth; this store is a cache of it. `hydrate()`
//     fills it on boot and `reloadFromDb()` re-reads it after an import or a
//     sync pull replaces the document wholesale.
//  3. Progress is keyed by question id and is NEVER scoped by the active state.
//     That is the whole reason switching Bundesland is lossless: federal
//     progress is shared by definition, and the previous state's rows simply
//     stop being in the active deck without being touched. See `switchState`.
//
// `settings.state` is `null` until onboarding picks one. Callers that need a
// definite state must handle `null` rather than defaulting to a state the user
// never chose — a wrong default would silently teach the wrong 10 questions.

import { create } from 'zustand';
import {
  addXp as dbAddXp,
  appendMock,
  appendSession,
  awardBadge as dbAwardBadge,
  dayKey,
  loadProgressDoc,
  markPracticeDay,
  openDb,
  resetAll as dbResetAll,
  resetState as dbResetState,
  saveSettings,
  updateQuestionProgress,
} from '@/lib/db';
import { announceLocalWrite } from '@/lib/db/crossTab';
import { enqueue } from '@/lib/db/outbox';
import { hasSignedInSyncAccount } from '@/lib/sync/active';
import { recordAnswer, setFlag, setNote as applyNote, type ProgressMap } from '@/lib/progressModel';
import type { StateCode } from '@/data/states';
import type {
  MockResult,
  Mutation,
  PracticeDays,
  QuestionId,
  QuestionProgress,
  SessionResult,
  Settings,
} from '@/types';

/** Outbox mutation ids only need to be unique per device; the merge dedupes by id. */
function mutationId(): string {
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Enqueue is best-effort: sync is an optional upgrade, so a failure to record a
 * mutation must never fail the user's answer. The local write already happened
 * and IndexedDB remains correct; the worst case is that this one change reaches
 * other devices via a full-document merge instead of an incremental push.
 *
 * Nothing is queued while no account is signed in. The queue only ever drains
 * into a signed-in account, sign-out clears it, and the first cycle after a
 * sign-in pushes the whole document regardless (`mutationsFromDoc` in
 * `sync/cycle.ts`) — so queueing for a signed-out user only grew the outbox by
 * a row per answer, forever, for nothing.
 */
async function tryEnqueue(mutation: Mutation): Promise<void> {
  if (!hasSignedInSyncAccount()) return;
  try {
    await enqueue(mutation);
  } catch (err) {
    console.warn('[store] could not enqueue mutation; local write is still safe', err);
  }
}

/**
 * Whether this browser is actually keeping what the user does.
 *
 *  - `ok`          — writes are reaching IndexedDB.
 *  - `unavailable` — the database could not be opened at all (blocked storage,
 *                    some private modes). The app runs from memory only.
 *  - `failed`      — the database opened but a write was refused (typically a
 *                    full disk: `QuotaExceededError`). Earlier work is safe; the
 *                    latest is only in memory.
 *
 * Anything but `ok` keeps a warning on screen: otherwise the user studies under
 * the impression that their progress counts.
 */
export type PersistenceStatus = 'ok' | 'unavailable' | 'failed';

export interface AppState {
  /** False until `hydrate()` has read IndexedDB. The UI must not render progress-dependent screens before this flips. */
  readonly hydrated: boolean;
  readonly persistence: PersistenceStatus;
  readonly settings: Settings;
  readonly progress: ProgressMap;
  readonly sessions: readonly SessionResult[];
  readonly mocks: readonly MockResult[];
  readonly practiceDays: PracticeDays;
  readonly badges: Readonly<Record<string, number>>;
  readonly xp: number;

  hydrate(): Promise<void>;
  reloadFromDb(): Promise<void>;

  patchSettings(patch: Partial<Settings>): Promise<void>;
  switchState(state: StateCode): Promise<void>;

  /** `retry`: the same-session retry of a question just missed — recorded, but not a recall (see `recordAnswer`). */
  answer(
    questionId: QuestionId,
    input: { correct: boolean; hintsUsed: number; retry?: boolean },
    now?: number,
  ): Promise<QuestionProgress>;
  toggleFlag(questionId: QuestionId, now?: number): Promise<void>;
  setNote(questionId: QuestionId, note: string, now?: number): Promise<void>;

  finishSession(result: SessionResult): Promise<void>;
  finishMock(result: MockResult): Promise<void>;
  grantBadge(badge: string, now?: number): Promise<void>;
  gainXp(delta: number): Promise<void>;

  /** Clears progress for the currently-selected state only. Federal progress and other states survive. */
  resetCurrentState(): Promise<number>;
  resetEverything(): Promise<ResetAllOutcome>;
  /**
   * Wipe every local trace of the data and leave the cloud copy alone.
   *
   * Offered on sign-out, for the shared-computer case: the user's work should
   * keep existing in their account and stop existing on this machine. That makes
   * it the exact opposite of {@link resetEverything}, which destroys both — and
   * the reason it cannot be implemented as "reset, then sign out".
   */
  wipeLocalData(): Promise<void>;
  deleteAccount(): Promise<DeleteAccountOutcome>;
}

/**
 * What happened to the *cloud* copy during `resetEverything()`. The local wipe
 * is unconditional and has already succeeded by the time this is returned.
 *
 *  - `skipped`  — there was no cloud copy to erase: sync is unconfigured, or
 *                 nobody is signed in. Nothing to tell the user.
 *  - `cleared`  — the cloud copy was overwritten and the server acknowledged it.
 *  - `failed`   — the cloud copy could not be reached. The UI MUST say so: the
 *                 user asked for their data to be destroyed and a copy of it may
 *                 still exist. Silently reporting success here would be a lie.
 */
export type ResetCloudOutcome = 'skipped' | 'cleared' | 'failed';

export interface ResetAllOutcome {
  readonly cloud: ResetCloudOutcome;
}

/**
 * What happened when the user asked for their account to be deleted.
 *
 * Deletion is a sequence — cloud document, then auth record, then local data —
 * and the steps fail independently, so a single boolean would force the UI to
 * either overclaim or say nothing. Each value corresponds to a different true
 * sentence:
 *
 *  - `deleted`   — everything is gone: cloud document, account, local data.
 *  - `skipped`   — sync was never configured, or nobody is signed in, so there
 *                  was no account. The local data is untouched; this is not an
 *                  error and the user should not be alarmed by it.
 *  - `cancelled` — the user dismissed the re-authentication popup. Their own
 *                  decision, not a fault, so the UI stays quiet. See the
 *                  `'reauth-cancelled'` note in `sync/firestore.ts`: the cloud
 *                  document is already gone by the time re-auth is asked for, so
 *                  the account exists but is empty.
 *  - `failed`    — say plainly that the account may still exist and offer a
 *                  retry. Local data is deliberately left in place: wiping it
 *                  here would destroy the user's only remaining copy while the
 *                  cloud one survives.
 */
export type DeleteAccountOutcome = 'deleted' | 'skipped' | 'cancelled' | 'failed';

/**
 * Pre-hydration defaults. `state: null` and `onboarded: false` are what route
 * guards read to send a first-run user into the wizard, so they must be the
 * initial values rather than an optimistic guess.
 */
const INITIAL_SETTINGS: Settings = {
  state: null,
  uiLocale: 'en',
  translation: 'off',
  alwaysShowTranslation: false,
  mockTranslations: false,
  recallFirst: true,
  tts: true,
  ttsAutoplay: false,
  theme: 'system',
  onboarded: false,
  updatedAt: 0,
};

/**
 * Counts local writes that have reached IndexedDB. Bumped by every action after
 * its write commits and before it updates the cache, so `reloadFromDb()` can
 * tell whether its read is older than something already on screen.
 */
let localWrites = 0;

/** After this many reads that each overlapped a write, a reload gives up. */
const MAX_RELOAD_ATTEMPTS = 5;

/** Store writes started but not yet settled; see {@link waitForPendingWrites}. */
let pendingWrites = 0;
const idleWaiters: Array<() => void> = [];

/**
 * Resolves once no store write is in flight, waiting out a short quiet period
 * so a chain of writes (a session commit is `finishSession` then `gainXp`) is
 * treated as one. For deliberate page reloads: an IndexedDB transaction still
 * running when the page unloads may be aborted, and the user's work with it.
 */
export async function waitForPendingWrites(quietMs = 50, maxWaitMs = 3_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    if (pendingWrites > 0) {
      await Promise.race([
        new Promise<void>((resolve) => idleWaiters.push(resolve)),
        new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, deadline - Date.now()))),
      ]);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, quietMs));
    if (pendingWrites === 0 || Date.now() >= deadline) return;
  }
}

export const useAppStore = create<AppState>((set, get) => {
  /**
   * Run one write without ever letting it reject. Every action updates memory
   * FIRST and persists second, so a failed write costs durability but never the
   * action itself: the onboarding wizard still advances, the answer still counts
   * on screen. The failure is recorded in `persistence` for the warning banner.
   *
   * @returns the write's result, or `undefined` when it did not happen.
   */
  async function persist<T>(label: string, write: () => Promise<T>): Promise<T | undefined> {
    // The database never opened: every write would fail the same way.
    if (get().persistence === 'unavailable') return undefined;
    pendingWrites += 1;
    try {
      const result = await write();
      localWrites += 1;
      announceLocalWrite();
      return result;
    } catch (err) {
      console.error(`[store] could not save ${label}; keeping it in memory only`, err);
      set({ persistence: 'failed' });
      return undefined;
    } finally {
      pendingWrites -= 1;
      if (pendingWrites === 0) for (const resolve of idleWaiters.splice(0)) resolve();
    }
  }

  /** Shared body of `toggleFlag` / `setNote`: read-modify-write one stored record. */
  async function writeProgress(
    questionId: QuestionId,
    update: (prev: QuestionProgress | undefined) => QuestionProgress,
    now: number,
  ): Promise<void> {
    const optimistic = update(get().progress[questionId]);
    set((s) => ({ progress: { ...s.progress, [questionId]: optimistic } }));
    const stored = await persist(`progress[${questionId}]`, () =>
      updateQuestionProgress(questionId, (prev) => update(prev ?? undefined), now),
    );
    if (stored === undefined) return;
    set((s) => ({ progress: { ...s.progress, [questionId]: stored } }));
    await tryEnqueue({ kind: 'progress', id: mutationId(), at: now, questionId, value: stored });
  }

  return {
    hydrated: false,
    persistence: 'ok',
    settings: INITIAL_SETTINGS,
    progress: {},
    sessions: [],
    mocks: [],
    practiceDays: {},
    badges: {},
    xp: 0,

    async hydrate() {
      if (get().hydrated) return;
      await get().reloadFromDb();
    },

    async reloadFromDb() {
      try {
        // A reload reads every store and only then replaces the cache. If an
        // action writes in between (sync reloads while the user is answering),
        // the read predates that write, and applying it would put the old value
        // back on screen — and then on disk, because the next answer builds on
        // the cached record. So: read again until no write happened during the
        // read. Each write is user-paced, so this settles on the second read.
        //
        // `loadProgressDoc` serves an empty document when the database will not
        // open, which left a first-run user stuck on onboarding step 1: every write
        // rejected, unseen. Opening it here first lets that failure reach the
        // in-memory fallback below instead.
        await openDb();
        for (let attempt = 1; ; attempt++) {
          const writesBefore = localWrites;
          const doc = await loadProgressDoc();
          if (localWrites !== writesBefore) {
            if (attempt < MAX_RELOAD_ATTEMPTS) continue;
            // Still racing after several reads: keep the cache, which every
            // action keeps current itself. The next reload picks up the rest.
            if (get().hydrated) {
              console.warn('[store] local writes kept landing during reload; keeping the in-memory state');
              return;
            }
          }
          set({
            hydrated: true,
            settings: doc.settings,
            progress: doc.progress,
            sessions: doc.sessions,
            mocks: doc.mocks,
            practiceDays: doc.practiceDays,
            badges: doc.badges,
            xp: doc.xp,
          });
          return;
        }
      } catch (err) {
        // A browser with IndexedDB blocked (private mode, hostile settings) must
        // still get a usable app rather than an infinite loading spinner. We mark
        // ourselves hydrated with in-memory defaults; nothing will persist, but
        // the user can still study.
        console.error('[store] could not load from IndexedDB; continuing in memory only', err);
        set({ hydrated: true, persistence: 'unavailable' });
      }
    },

    async patchSettings(patch) {
      const now = Date.now();
      set((s) => ({ settings: { ...s.settings, ...patch, updatedAt: now } }));
      const stored = await persist('settings', () => saveSettings(patch, now));
      if (stored === undefined) return;
      // The stored record can hold more than the patch (another tab's change), and
      // re-applying it also undoes a reload that read the disk mid-write.
      set({ settings: stored });
      await tryEnqueue({ kind: 'settings', id: mutationId(), at: stored.updatedAt, value: stored });
    },

    /**
     * Switching Bundesland is a settings change and nothing more. We deliberately
     * do NOT delete or migrate progress: the previous state's rows stay on disk,
     * so switching back restores them exactly. Federal progress is shared by all
     * 16 states because it is keyed by question id.
     */
    async switchState(state) {
      await get().patchSettings({ state });
    },

    async answer(questionId, input, now = Date.now()) {
      const record = (prev: QuestionProgress | undefined): QuestionProgress =>
        recordAnswer(prev, { correct: input.correct, hintsUsed: input.hintsUsed, retry: input.retry === true, now });
      const optimistic = record(get().progress[questionId]);
      set((s) => ({ progress: { ...s.progress, [questionId]: optimistic } }));

      // Built from the STORED record inside one transaction, not from this tab's
      // cache: with two tabs open the cache is missing the other tab's answers, and
      // a record built from it would overwrite them.
      const stored = await persist(`progress[${questionId}]`, () =>
        updateQuestionProgress(questionId, (prev) => record(prev ?? undefined), now),
      );
      const next = stored ?? optimistic;
      set((s) => ({ progress: { ...s.progress, [questionId]: next } }));

      // Answering is what counts as practising today — record it here rather than
      // at session end so an abandoned session still keeps the streak honest.
      const day = dayKey(now);
      if (!get().practiceDays[day]) {
        set((s) => ({ practiceDays: { ...s.practiceDays, [day]: true } }));
        const marked = await persist('practice day', async () => {
          await markPracticeDay(day, now);
          return true;
        });
        set((s) => ({ practiceDays: { ...s.practiceDays, [day]: true } }));
        if (marked === true) await tryEnqueue({ kind: 'practiceDay', id: mutationId(), at: now, day });
      }

      if (stored !== undefined) {
        await tryEnqueue({ kind: 'progress', id: mutationId(), at: now, questionId, value: stored });
      }
      return next;
    },

    async toggleFlag(questionId, now = Date.now()) {
      // The *intent* comes from what this tab shows (the user pressed "flag"); the
      // rest of the record comes from disk, so another tab's answers survive.
      const flagged = !(get().progress[questionId]?.flagged ?? false);
      await writeProgress(questionId, (prev) => setFlag(prev, flagged, now), now);
    },

    async setNote(questionId, note, now = Date.now()) {
      await writeProgress(questionId, (prev) => applyNote(prev, note, now), now);
    },

    async finishSession(result) {
      // Upsert by id, in memory as on disk: a session checkpointed when the page
      // was hidden is committed again under the same id when it is finished, and
      // must not then appear twice in the history.
      const upsert = (s: AppState) => ({ sessions: [...s.sessions.filter((x) => x.id !== result.id), result] });
      set(upsert);
      const saved = await persist('session', async () => {
        await appendSession(result);
        return true;
      });
      set(upsert);
      if (saved === true) {
        await tryEnqueue({ kind: 'session', id: mutationId(), at: result.finishedAt, value: result });
      }
    },

    async finishMock(result) {
      const upsert = (s: AppState) => ({ mocks: [...s.mocks.filter((x) => x.id !== result.id), result] });
      set(upsert);
      const saved = await persist('mock exam', async () => {
        await appendMock(result);
        return true;
      });
      set(upsert);
      if (saved === true) {
        await tryEnqueue({ kind: 'mock', id: mutationId(), at: result.finishedAt, value: result });
      }
    },

    async grantBadge(badge, now = Date.now()) {
      const shown = get().badges[badge];
      set((s) => ({ badges: { ...s.badges, [badge]: shown ?? now } }));
      // `awardBadge` is first-write-wins on disk and returns the stored time, so
      // re-earning a badge never moves its date.
      const earnedAt = await persist('badge', () => dbAwardBadge(badge, now));
      if (earnedAt === undefined) return;
      set((s) => ({ badges: { ...s.badges, [badge]: earnedAt } }));
      await tryEnqueue({ kind: 'badge', id: mutationId(), at: now, badge, earnedAt });
    },

    async gainXp(delta) {
      set((s) => ({ xp: Math.max(0, s.xp + (Number.isFinite(delta) ? delta : 0)) }));
      const total = await persist('XP', () => dbAddXp(delta));
      if (total === undefined) return;
      set({ xp: total });
      await tryEnqueue({ kind: 'xp', id: mutationId(), at: Date.now(), value: total });
    },

    async resetCurrentState() {
      const state = get().settings.state;
      if (state === null) return 0;
      const removed = await dbResetState(state);
      localWrites += 1;
      announceLocalWrite();
      await get().reloadFromDb();
      return removed;
    },

    async resetEverything() {
      // The local wipe is the part the user actually asked for, so it happens
      // first and unconditionally. Everything after this point is about the cloud
      // copy and must not be able to undo it.
      await dbResetAll();
      localWrites += 1;
      announceLocalWrite();
      await get().reloadFromDb();
      const cloud = await clearCloudCopy();
      return { cloud };
    },

    async wipeLocalData() {
      // Deliberately just the local wipe — no `clearCloudCopy()`. Keeping the cloud
      // copy is the entire point of this action, and calling the reset path here
      // would silently destroy the data the user chose to keep.
      await dbResetAll();
      localWrites += 1;
      announceLocalWrite();
      await get().reloadFromDb();
    },

    async deleteAccount() {
      const outcome = await deleteCloudAccount();
      // Only wipe locally once the account is actually gone. On `'failed'` the
      // cloud copy may still exist and the local data may be the user's only
      // reachable copy; on `'cancelled'` the account is still theirs. In both cases
      // wiping would take away the fallback.
      if (outcome === 'deleted') {
        await dbResetAll();
        localWrites += 1;
        announceLocalWrite();
        await get().reloadFromDb();
      }
      return outcome;
    },
  };
});

/**
 * Best-effort erase of the cloud copy, called only from `resetEverything()`.
 *
 * This function NEVER throws. `DangerZone` invokes the reset as
 * `void confirmResetAll()` inside a `try/finally` with no `catch`, so a
 * rejection would surface as an unhandled promise rejection *and* swallow the
 * success message. The outcome is data, not an exception.
 *
 * Both imports are dynamic on purpose: the Firebase SDK is ~200 KB and must stay
 * out of the app shell for the overwhelmingly common case of a user who never
 * configures sync.
 */
async function clearCloudCopy(): Promise<ResetCloudOutcome> {
  try {
    const { isFirebaseConfigured } = await import('@/lib/firebase');
    // Placeholder config -> the noop adapter -> there is no cloud copy at all.
    if (!isFirebaseConfigured()) return 'skipped';

    const sync = await import('@/lib/sync/firestore');
    try {
      // `loadProgressDoc()` now returns the *cleared* document, which is exactly
      // what we want the remote to become: local and remote end byte-identical.
      const cleared = await loadProgressDoc();
      await sync.resetRemoteProgress(sync.createFirestoreAdapter(), cleared);
      return 'cleared';
    } catch (err) {
      // `signed-out` is not a failure worth alarming anyone about: if nobody ever
      // signed in on this device there is no cloud document to erase. Every other
      // code means a copy of the data the user asked us to destroy may still
      // exist, and we must say so rather than quietly print "Progress reset."
      if (sync.isSyncError(err) && err.code === 'signed-out') return 'skipped';
      throw err;
    }
  } catch (err) {
    console.error('[store] local data was cleared but the cloud copy was not', err);
    return 'failed';
  }
}

/**
 * Best-effort deletion of the cloud document *and* the account, called only from
 * `deleteAccount()`.
 *
 * Never throws, for the same reason as {@link clearCloudCopy}: the caller is a
 * confirm button, and the outcome is data rather than an exception. Unlike that
 * function this one runs *before* any local wipe — see `deleteAccount()`.
 *
 * Uses the driver's shared adapter rather than constructing its own. That matters
 * more here than anywhere else: deletion ends the session, and a private adapter
 * would end the session on an instance nothing else holds, leaving the panel in
 * Settings still saying "signed in as …" against an account that no longer
 * exists.
 */
async function deleteCloudAccount(): Promise<DeleteAccountOutcome> {
  try {
    const { isFirebaseConfigured } = await import('@/lib/firebase');
    if (!isFirebaseConfigured()) return 'skipped';

    const [{ getSyncAdapter }, sync] = await Promise.all([import('@/lib/sync/driver'), import('@/lib/sync/firestore')]);
    try {
      await sync.deleteSyncAccount(await getSyncAdapter());
      return 'deleted';
    } catch (err) {
      if (!sync.isSyncError(err)) throw err;
      // Nobody signed in: there is no account, so nothing was destroyed and
      // nothing needs reporting.
      if (err.code === 'signed-out') return 'skipped';
      if (err.code === 'reauth-cancelled') return 'cancelled';
      throw err;
    }
  } catch (err) {
    console.error('[store] the account could not be deleted', err);
    return 'failed';
  }
}

/* ───────────────────────────── selectors ─────────────────────────────── */
// Narrow hooks so components re-render on the slice they actually use rather
// than on every store write. Prefer these over `useAppStore(s => ...)` inline.

export const useHydrated = (): boolean => useAppStore((s) => s.hydrated);
export const usePersistence = (): PersistenceStatus => useAppStore((s) => s.persistence);
export const useSettings = (): Settings => useAppStore((s) => s.settings);
export const useActiveState = (): StateCode | null => useAppStore((s) => s.settings.state);
export const useProgress = (): ProgressMap => useAppStore((s) => s.progress);
export const useXp = (): number => useAppStore((s) => s.xp);
export const useBadges = (): Readonly<Record<string, number>> => useAppStore((s) => s.badges);
export const useSessions = (): readonly SessionResult[] => useAppStore((s) => s.sessions);
export const useMocks = (): readonly MockResult[] => useAppStore((s) => s.mocks);
export const usePracticeDays = (): PracticeDays => useAppStore((s) => s.practiceDays);

/** Progress for one question, or `undefined` if never answered. */
export const useQuestionProgress = (id: QuestionId): QuestionProgress | undefined => useAppStore((s) => s.progress[id]);

/**
 * True when the first-run wizard should take over. Checked by the route guard
 * rather than by individual screens, so there is one definition of "new user".
 */
export const useNeedsOnboarding = (): boolean =>
  useAppStore((s) => s.hydrated && (!s.settings.onboarded || s.settings.state === null));
