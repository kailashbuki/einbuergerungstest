import { useState, type ReactNode } from 'react';
import { useT } from '@/i18n/useT';

/**
 * A mailto link with a fallback for browsers where it opens nothing (no email
 * app set up, as on many Macs and PCs whose owners use webmail). Once clicked,
 * a line offers the same pre-filled message in Gmail or Outlook on the web, or
 * copied to the clipboard. Whether a mailto link opened anything cannot be
 * detected, so the line is shown after every click.
 */

export interface ReportLabels {
  readonly fallback: string;
  readonly copy: string;
  readonly copied: string;
}

interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly body: string;
}

export function parseMailto(href: string): Mail {
  const url = new URL(href);
  return {
    to: decodeURIComponent(url.pathname),
    subject: url.searchParams.get('subject') ?? '',
    body: url.searchParams.get('body') ?? '',
  };
}

export function gmailComposeUrl(href: string): string {
  const m = parseMailto(href);
  const q = new URLSearchParams({ view: 'cm', fs: '1', to: m.to, su: m.subject, body: m.body });
  return `https://mail.google.com/mail/?${q.toString()}`;
}

export function outlookComposeUrl(href: string): string {
  const m = parseMailto(href);
  const q = new URLSearchParams({ to: m.to, subject: m.subject, body: m.body });
  return `https://outlook.live.com/mail/0/deeplink/compose?${q.toString()}`;
}

export function mailAsText(href: string): string {
  const m = parseMailto(href);
  return `To: ${m.to}\nSubject: ${m.subject}\n\n${m.body}`;
}

export function useReportLabels(): ReportLabels {
  const { t } = useT();
  return { fallback: t('report.fallback'), copy: t('report.copy'), copied: t('report.copied') };
}

export function ReportAction({
  href,
  labels,
  className,
  testId,
  align = 'center',
  children,
}: {
  readonly href: string;
  readonly labels: ReportLabels;
  readonly className?: string;
  readonly testId?: string;
  readonly align?: 'center' | 'end';
  readonly children: ReactNode;
}): ReactNode {
  const [clicked, setClicked] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(mailAsText(href))
      .then(() => setCopied(true))
      .catch(() => undefined);
  };
  const linkClass = 'font-medium text-accent underline underline-offset-2';
  return (
    <div className={`flex flex-col ${align === 'end' ? 'items-end' : 'items-stretch'}`}>
      <a href={href} data-testid={testId} className={className} onClick={() => setClicked(true)}>
        {children}
      </a>
      {clicked ? (
        <p
          role="status"
          data-testid="report-fallback"
          className={`pt-1 text-[13px] text-fg-muted ${align === 'end' ? 'text-end' : 'text-center'}`}
        >
          {labels.fallback}{' '}
          <a href={gmailComposeUrl(href)} target="_blank" rel="noopener noreferrer" className={linkClass}>
            Gmail
          </a>
          {' · '}
          <a href={outlookComposeUrl(href)} target="_blank" rel="noopener noreferrer" className={linkClass}>
            Outlook
          </a>
          {' · '}
          <button type="button" onClick={copy} className={linkClass} data-testid="report-copy">
            {copied ? labels.copied : labels.copy}
          </button>
        </p>
      ) : null}
    </div>
  );
}
