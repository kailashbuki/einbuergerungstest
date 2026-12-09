// Asks before leaving a session or mock exam that is under way, whichever way
// the user leaves: the app name in the header, the bottom nav, settings, or the
// browser's back button. All of them are router navigations, so one blocker
// covers them all.

import { useContext, useEffect, useRef } from 'react';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom';
import { Button } from '@/components/ui/Button';

export interface LeaveConfirmProps {
  /** Block navigation away while this returns true. Read at navigation time. */
  readonly shouldBlock: () => boolean;
  readonly title: string;
  readonly message: string;
  readonly leaveLabel: string;
  readonly stayLabel: string;
  /** Runs just before leaving, e.g. to record what was answered so far. */
  readonly onLeave?: () => void;
}

/**
 * `useBlocker` needs a data router. The app always has one (`createBrowserRouter`);
 * a plain `<MemoryRouter>` in a unit test does not, and then there is nothing to
 * guard, so render nothing rather than throw.
 */
export function LeaveConfirm(props: LeaveConfirmProps) {
  const dataRouter = useContext(UNSAFE_DataRouterContext);
  return dataRouter === null ? null : <LeaveConfirmDialog {...props} />;
}

function LeaveConfirmDialog({ shouldBlock, title, message, leaveLabel, stayLabel, onLeave }: LeaveConfirmProps) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search) &&
      shouldBlock(),
  );
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const blocked = blocker.state === 'blocked';

  useEffect(() => {
    // Focus the safe choice, so Enter or Space does not throw a session away.
    if (blocked) dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [blocked]);

  if (!blocked) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-fg/40 p-4" role="presentation">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        data-testid="leave-confirm"
        className="w-full max-w-md rounded-xl bg-surface-raised p-4 shadow-lg"
        onKeyDown={(e) => {
          if (e.key === 'Escape') blocker.reset();
        }}
      >
        <p className="font-semibold text-fg">{title}</p>
        <p className="mt-1 text-sm text-fg-muted">{message}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => blocker.reset()}>
            {stayLabel}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onLeave?.();
              blocker.proceed();
            }}
          >
            {leaveLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
