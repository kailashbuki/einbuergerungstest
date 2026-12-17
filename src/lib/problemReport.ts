/**
 * "Report a problem": a mailto link that opens the visitor's own email app with
 * a message to the maintainer, pre-filled with what helps reproduce a problem.
 *
 * No server and no key: the message goes from the visitor's mailbox. Included
 * below the visitor's own text: the deploy it happened on, the screen size,
 * the browser, the interface and translation languages and the Bundesland.
 * Nothing about their answers or progress.
 */

export const REPORT_EMAIL = 'kailash.buki@gmail.com';

export interface ReportContext {
  readonly build: string;
  readonly uiLocale: string;
  readonly translation: string;
  readonly state: string | null;
  readonly userAgent: string;
  readonly screen: string;
}

export function reportContext(o: { uiLocale: string; translation: string; state: string | null }): ReportContext {
  return {
    build: (import.meta.env.VITE_BUILD_ID ?? 'dev').slice(0, 7),
    uiLocale: o.uiLocale,
    translation: o.translation,
    state: o.state,
    userAgent: navigator.userAgent,
    screen: `${window.screen.width}×${window.screen.height}`,
  };
}

/** What is attached to every report, one line each. */
export function contextLines(ctx: ReportContext): string[] {
  return [
    `Version: ${ctx.build}`,
    `Language: ${ctx.uiLocale}, translation: ${ctx.translation}`,
    `Bundesland: ${ctx.state ?? '–'}`,
    `Screen: ${ctx.screen}`,
    `Browser: ${ctx.userAgent}`,
  ];
}

/**
 * The mailto: URL. `prompt` is the localized line the visitor writes under;
 * `details` (what the report is about: a question, an error) go first below it.
 */
export function reportMailto(
  subject: string,
  prompt: string,
  ctx: ReportContext,
  details: readonly string[] = [],
): string {
  const body = [prompt, '', '', '', '———', ...details, ...contextLines(ctx)].join('\n');
  // encodeURIComponent, not URLSearchParams: mail apps read `+` literally.
  return `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
