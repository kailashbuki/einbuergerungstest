/**
 * "Something changed on disk" pings between tabs of the same origin.
 *
 * IndexedDB is shared by every tab, but each tab's store is a private in-memory
 * cache of it. Without a ping, a second tab keeps showing (and scheduling from)
 * progress the first tab has already moved past. The message carries no data —
 * the receiver re-reads IndexedDB, which stays the only source of truth.
 *
 * Best-effort throughout: a browser without `BroadcastChannel` simply gets the
 * old behaviour (each tab catches up on its next reload), and nothing here can
 * fail a write.
 */

export const CROSS_TAB_CHANNEL = 'ebt-progress';

interface ChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: () => void): void;
  removeEventListener(type: 'message', listener: () => void): void;
  close(): void;
}

let channel: ChannelLike | null | undefined;

function getChannel(): ChannelLike | null {
  if (channel !== undefined) return channel;
  try {
    if (typeof BroadcastChannel !== 'function') {
      channel = null;
    } else {
      const opened = new BroadcastChannel(CROSS_TAB_CHANNEL);
      // Node (the test runner) keeps the process alive while a channel is open.
      (opened as { unref?: () => void }).unref?.();
      channel = opened;
    }
  } catch {
    channel = null;
  }
  return channel;
}

/** Tell other tabs that this tab just wrote to the database. Never throws. */
export function announceLocalWrite(): void {
  try {
    getChannel()?.postMessage({ type: 'changed' });
  } catch {
    // A closed or unsupported channel only costs the other tabs freshness.
  }
}

/**
 * Run `onChange` when another tab writes. Calls arriving in a burst (an answer
 * writes progress, the streak and XP within milliseconds) are folded into one.
 *
 * @returns an unsubscribe function.
 */
export function onOtherTabWrite(onChange: () => void, debounceMs = 150): () => void {
  const ch = getChannel();
  if (ch === null) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listener = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onChange();
    }, debounceMs);
  };
  ch.addEventListener('message', listener);
  return () => {
    if (timer !== null) clearTimeout(timer);
    ch.removeEventListener('message', listener);
  };
}

/** Test seam: forget the channel so the next call opens a fresh one. */
export function resetCrossTabForTests(): void {
  try {
    channel?.close();
  } catch {
    // ignore
  }
  channel = undefined;
}
