import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportMailto, type ReportContext } from '@/lib/problemReport';
import { gmailComposeUrl, mailAsText, outlookComposeUrl, parseMailto, ReportAction } from './ReportAction';

const CTX: ReportContext = {
  build: 'abc1234',
  uiLocale: 'de',
  translation: 'off',
  state: 'BW',
  userAgent: 'UA',
  screen: '1×1',
};
const HREF = reportMailto('einbt.de – Frage F042', 'Was ist falsch?', CTX, ['Question: F042']);
const LABELS = { fallback: 'Nothing opened? Open in', copy: 'Copy message', copied: 'Copied' };

describe('the webmail fallbacks', () => {
  it('read the same address, subject and body back out of the mailto link', () => {
    const m = parseMailto(HREF);
    expect(m.to).toBe('kailash.buki@gmail.com');
    expect(m.subject).toBe('einbt.de – Frage F042');
    expect(m.body).toContain('Question: F042');
    expect(m.body.startsWith('Was ist falsch?')).toBe(true);
  });

  it('pre-fill Gmail and Outlook compose pages with that message', () => {
    const g = new URL(gmailComposeUrl(HREF));
    expect(g.origin + g.pathname).toBe('https://mail.google.com/mail/');
    expect(g.searchParams.get('view')).toBe('cm');
    expect(g.searchParams.get('to')).toBe('kailash.buki@gmail.com');
    expect(g.searchParams.get('su')).toBe('einbt.de – Frage F042');
    expect(g.searchParams.get('body')).toContain('Version: abc1234');
    const o = new URL(outlookComposeUrl(HREF));
    expect(o.origin + o.pathname).toBe('https://outlook.live.com/mail/0/deeplink/compose');
    expect(o.searchParams.get('subject')).toBe('einbt.de – Frage F042');
    expect(o.searchParams.get('body')).toContain('Question: F042');
  });

  it('copy as plain text with the address and subject on top', () => {
    const text = mailAsText(HREF);
    expect(text.startsWith('To: kailash.buki@gmail.com\nSubject: einbt.de – Frage F042\n\nWas ist falsch?')).toBe(true);
  });
});

describe('ReportAction', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('shows the fallbacks only after the link is clicked', () => {
    render(
      <ReportAction href={HREF} labels={LABELS} testId="r">
        Send feedback
      </ReportAction>,
    );
    expect(screen.queryByTestId('report-fallback')).toBeNull();
    const link = screen.getByTestId('r');
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    const fallback = screen.getByTestId('report-fallback');
    expect(fallback).toHaveTextContent('Nothing opened? Open in Gmail · Outlook · Copy message');
    expect(screen.getByRole('link', { name: 'Gmail' })).toHaveAttribute('target', '_blank');
  });

  it('copies the message and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(
      <ReportAction href={HREF} labels={LABELS} testId="r">
        Send feedback
      </ReportAction>,
    );
    const link = screen.getByTestId('r');
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    fireEvent.click(screen.getByTestId('report-copy'));
    expect(writeText).toHaveBeenCalledWith(mailAsText(HREF));
    await waitFor(() => expect(screen.getByTestId('report-copy')).toHaveTextContent('Copied'));
  });
});
