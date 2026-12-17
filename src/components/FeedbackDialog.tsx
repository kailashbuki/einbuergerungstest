// The feedback form: a message, an optional reply address, Send. Delivered by
// `lib/feedback.ts`; if that fails (offline, the service down), the same message
// can still go by email (`ReportAction`), so nothing typed is lost.
//
// Modal like `ConfirmDialog`: rendered into <body>, the page behind it inert,
// Escape closes, Tab stays inside, focus returns to the opener on close.

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/i18n/useT';
import { useSettings } from '@/store';
import { isEmailish, sendFeedback } from '@/lib/feedback';
import { reportContext, reportMailto } from '@/lib/problemReport';
import { Button } from './ui/Button';
import { ReportAction, useReportLabels } from './ReportAction';

export interface FeedbackDialogProps {
  readonly title: string;
  readonly subject: string;
  /** The line the message box asks, e.g. "What is wrong with this question?". */
  readonly prompt: string;
  /** What the report is about, sent below the message (a question id and text). */
  readonly details?: readonly string[];
  readonly onClose: () => void;
  /** For tests. */
  readonly send?: typeof sendFeedback;
}

type Phase = 'editing' | 'sending' | 'sent' | 'failed';

export function FeedbackDialog({
  title,
  subject,
  prompt,
  details = [],
  onClose,
  send = sendFeedback,
}: FeedbackDialogProps) {
  const { t } = useT();
  const labels = useReportLabels();
  const { uiLocale, translation, state } = useSettings();
  const [message, setMessage] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [phase, setPhase] = useState<Phase>('editing');
  const titleId = useId();
  const messageId = useId();
  const emailId = useId();
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const madeInert: Element[] = [];
    for (const el of document.body.children) {
      if (el === backdropRef.current || el.hasAttribute('inert')) continue;
      el.setAttribute('inert', '');
      madeInert.push(el);
    }
    messageRef.current?.focus();
    return () => {
      for (const el of madeInert) el.removeAttribute('inert');
      before?.focus?.();
    };
  }, []);

  const ctx = reportContext({ uiLocale, translation, state });
  const emailOk = isEmailish(replyTo.trim());
  // After a failure, Send tries again.
  const canSend = message.trim() !== '' && emailOk && (phase === 'editing' || phase === 'failed');

  const submit = async () => {
    if (!canSend) return;
    setPhase('sending');
    const ok = await send({ subject, message, replyTo, details, ctx });
    setPhase(ok ? 'sent' : 'failed');
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [
      ...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], textarea, input') ?? []),
    ];
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const field =
    'w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-[16px] text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent';

  let body: ReactNode;
  if (phase === 'sent') {
    body = (
      <>
        <p role="status" className="text-[15px] text-fg" data-testid="feedback-sent">
          {t('feedback.sent')}
        </p>
        <div className="mt-5 flex">
          <Button className="flex-1" onClick={onClose}>
            {t('feedback.close')}
          </Button>
        </div>
      </>
    );
  } else {
    body = (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor={messageId} className="block text-[15px] text-fg">
          {prompt}
        </label>
        <textarea
          id={messageId}
          ref={messageRef}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={5}
          maxLength={4000}
          required
          data-testid="feedback-message"
          className={`mt-1.5 resize-y ${field}`}
        />
        <label htmlFor={emailId} className="mt-3 block text-[15px] text-fg">
          {t('feedback.email')}
        </label>
        <input
          id={emailId}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={replyTo}
          onChange={(e) => setReplyTo(e.target.value)}
          aria-invalid={!emailOk}
          data-testid="feedback-email"
          className={`mt-1.5 ${field}`}
        />
        <p className="mt-2 text-[13px] text-fg-muted">{t('feedback.included')}</p>
        {phase === 'failed' ? (
          <div
            role="alert"
            className="mt-3 rounded-xl bg-surface p-3 text-[14px] text-fg"
            data-testid="feedback-failed"
          >
            <p>{t('feedback.failed')}</p>
            <ReportAction
              href={reportMailto(subject, message, ctx, details)}
              labels={labels}
              className="inline-flex min-h-touch items-center font-medium text-accent underline underline-offset-2"
            >
              {t('feedback.byEmail')}
            </ReportAction>
          </div>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="secondary" className="!min-w-fit flex-1 whitespace-nowrap" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            disabled={!canSend}
            className="!min-w-fit flex-1 whitespace-nowrap"
            data-testid="feedback-send"
          >
            {phase === 'sending' ? t('feedback.sending') : t('feedback.send')}
          </Button>
        </div>
      </form>
    );
  }

  return createPortal(
    <div
      ref={backdropRef}
      role="presentation"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget && phase !== 'sending') onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="feedback-dialog"
        onKeyDown={onKeyDown}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-surface-raised p-5 shadow-[0_20px_50px_rgb(0_0_0/0.25)] ring-1 ring-line dark:ring-white/10"
      >
        <h2 id={titleId} className="mb-3 text-[17px] font-semibold text-fg">
          {title}
        </h2>
        {body}
      </div>
    </div>,
    document.body,
  );
}
