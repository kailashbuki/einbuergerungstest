import { Component, type ErrorInfo, type ReactNode } from 'react';
import { EN_MESSAGES } from '@/i18n/index';
import { Button } from './Button';

export interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly error: Error | null;
}

/**
 * Top-level crash guard using the `err.*` strings. Deliberately reads
 * `EN_MESSAGES` directly rather than `useT()` — a component that crashed
 * because of a broken i18n context must not depend on that same context to
 * render its own fallback UI.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] caught render error', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  public override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <CrashScreen
        title={EN_MESSAGES['err.title'] ?? ''}
        message={EN_MESSAGES['err.generic'] ?? ''}
        reloadLabel={EN_MESSAGES['err.reload'] ?? ''}
        onReload={this.handleReload}
      />
    );
  }
}

export interface CrashScreenProps {
  readonly title: string;
  readonly message: string;
  readonly reloadLabel: string;
  readonly onReload: () => void;
}

/**
 * The one "something went wrong" screen. Shared by this boundary and the
 * router's `errorElement` (see `RouteError`), so a crash looks the same wherever
 * it is caught. Takes its strings as props so each caller decides whether it can
 * trust the i18n context.
 */
export function CrashScreen({ title, message, reloadLabel, onReload }: CrashScreenProps): ReactNode {
  return (
    <div
      role="alert"
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface p-6 text-center text-fg"
    >
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-fg-muted">{message}</p>
      <Button onClick={onReload}>{reloadLabel}</Button>
    </div>
  );
}
