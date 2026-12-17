import { Component, type ErrorInfo, type ReactNode } from 'react';
import { EN_MESSAGES } from '@/i18n/index';
import { Button, buttonClassName } from './Button';
import { reportContext, reportMailto } from '@/lib/problemReport';
import { ReportAction, type ReportLabels } from '@/components/ReportAction';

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
        report={{
          label: EN_MESSAGES['about.report'] ?? '',
          labels: {
            fallback: EN_MESSAGES['report.fallback'] ?? '',
            copy: EN_MESSAGES['report.copy'] ?? '',
            copied: EN_MESSAGES['report.copied'] ?? '',
          },
          href: errorReportHref(
            EN_MESSAGES['err.report.subject'] ?? '',
            EN_MESSAGES['err.report.prompt'] ?? '',
            error,
            document.documentElement.lang || 'en',
          ),
        }}
      />
    );
  }
}

export interface CrashScreenProps {
  readonly title: string;
  readonly message: string;
  readonly reloadLabel: string;
  readonly onReload: () => void;
  /** A "Send feedback" link with the error filled in. */
  readonly report?: { readonly label: string; readonly href: string; readonly labels: ReportLabels };
}

/**
 * The report email for a crash: the error's own message and where it happened.
 * Reads no settings, because the store may be what broke.
 */
export function errorReportHref(subject: string, prompt: string, error: unknown, uiLocale: string): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return reportMailto(subject, prompt, reportContext({ uiLocale, translation: '?', state: null }), [
    `Error: ${text.slice(0, 300)}`,
    `Page: ${window.location.pathname}`,
  ]);
}

/**
 * The one "something went wrong" screen. Shared by this boundary and the
 * router's `errorElement` (see `RouteError`), so a crash looks the same wherever
 * it is caught. Takes its strings as props so each caller decides whether it can
 * trust the i18n context.
 */
export function CrashScreen({ title, message, reloadLabel, onReload, report }: CrashScreenProps): ReactNode {
  return (
    <div
      role="alert"
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface p-6 text-center text-fg"
    >
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-fg-muted">{message}</p>
      <Button onClick={onReload}>{reloadLabel}</Button>
      {report !== undefined ? (
        <ReportAction
          href={report.href}
          labels={report.labels}
          testId="report-error"
          className={buttonClassName('ghost', undefined, { tone: 'accent' })}
        >
          {report.label}
        </ReportAction>
      ) : null}
    </div>
  );
}
