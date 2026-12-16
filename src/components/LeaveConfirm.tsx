// Asks before leaving a session or mock exam that is under way, whichever way
// the user leaves: the app name in the header, the bottom nav, settings, or the
// browser's back button. All of them are router navigations, so one blocker
// covers them all.

import { useContext } from 'react';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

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
  if (blocker.state !== 'blocked') return null;

  return (
    <ConfirmDialog
      title={title}
      message={message}
      confirmLabel={leaveLabel}
      cancelLabel={stayLabel}
      onConfirm={() => {
        onLeave?.();
        blocker.proceed();
      }}
      onCancel={() => blocker.reset()}
      testId="leave-confirm"
    />
  );
}
