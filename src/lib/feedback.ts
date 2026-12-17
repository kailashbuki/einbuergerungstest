/**
 * Feedback sent from inside the app, delivered to the maintainer by email via
 * Web3Forms (https://web3forms.com). The site has no server of its own, so a
 * form service does the sending.
 *
 * The access key is public by design: it can only deliver to the address the
 * form was created for, and the form only accepts submissions from einbt.de.
 *
 * Sent: the visitor's message, their email address if they chose to give one
 * (for a reply), what the report is about (a question id and its text), and
 * the context lines in `problemReport.ts`. Never answers or progress.
 */
import { contextLines, type ReportContext } from './problemReport';

export const WEB3FORMS_KEY = '63a1bdbb-f59f-431c-be5d-42510a6f1800';
export const WEB3FORMS_URL = 'https://api.web3forms.com/submit';

export interface Feedback {
  readonly subject: string;
  readonly message: string;
  readonly replyTo: string;
  readonly details: readonly string[];
  readonly ctx: ReportContext;
}

/** A plausible email address, or empty. Not a validator: the form service checks it too. */
export function isEmailish(value: string): boolean {
  return value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function feedbackPayload(f: Feedback): Record<string, string | boolean> {
  const text = [f.message.trim(), '', '———', ...f.details, ...contextLines(f.ctx)].join('\n');
  const reply = f.replyTo.trim();
  return {
    access_key: WEB3FORMS_KEY,
    subject: f.subject,
    from_name: 'einbt.de',
    message: text,
    // Web3Forms' spam trap: a real visitor never fills it.
    botcheck: false,
    ...(reply !== '' ? { email: reply } : {}),
  };
}

export async function sendFeedback(f: Feedback, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(WEB3FORMS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(feedbackPayload(f)),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
    return data?.success === true;
  } catch {
    return false;
  }
}
