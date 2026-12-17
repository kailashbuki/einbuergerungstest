// A confirmation in the middle of the screen, over a dimmed and blurred page:
// ending a session, leaving an exam, submitting one. Rendered into <body> so
// no sticky bar or overlay can sit above it.
//
// The safe choice (cancel) has focus when it opens, so Enter or Space never
// throws work away; Escape cancels; Tab stays inside; focus returns to where
// it was on close. Everything else in <body> is `inert` while it is open, so
// neither a pointer, a screen reader's virtual cursor nor an `autoFocus` behind
// it can reach the page.

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';

export interface ConfirmDialogProps {
  /** Bold first line. Optional: a single sentence can go in `message` alone. */
  readonly title?: string;
  readonly message?: ReactNode;
  /** Names the dialog when there is no title. */
  readonly label?: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** `danger` draws the confirm button in red: the choice loses something. */
  readonly tone?: 'default' | 'danger';
  readonly testId?: string;
}

export function ConfirmDialog({
  title,
  message,
  label,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  tone = 'default',
  testId,
}: ConfirmDialogProps) {
  const titleId = useId();
  const messageId = useId();
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Only the siblings this dialog made inert are given back, so a page that
    // was already inert for its own reasons stays that way.
    const madeInert: Element[] = [];
    for (const el of document.body.children) {
      if (el === backdropRef.current || el.hasAttribute('inert')) continue;
      el.setAttribute('inert', '');
      madeInert.push(el);
    }
    cancelRef.current?.focus();
    return () => {
      for (const el of madeInert) el.removeAttribute('inert');
      before?.focus?.();
    };
  }, []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const buttons = [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    if (buttons.length === 0) return;
    const first = buttons[0]!;
    const last = buttons[buttons.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      ref={backdropRef}
      role="presentation"
      // A fixed dark scrim in both themes: `bg-fg/30` turned light in dark mode.
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      // A tap on the backdrop is "never mind", like Escape.
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={title !== undefined ? titleId : undefined}
        aria-label={title === undefined ? label : undefined}
        aria-describedby={message !== undefined ? messageId : undefined}
        data-testid={testId}
        onKeyDown={onKeyDown}
        className="w-full max-w-md rounded-2xl bg-surface-raised p-5 text-center shadow-[0_20px_50px_rgb(0_0_0/0.25)] ring-1 ring-line dark:ring-white/10"
      >
        {title !== undefined ? (
          <p id={titleId} className="text-[17px] font-semibold text-fg">
            {title}
          </p>
        ) : null}
        {message !== undefined ? (
          <p id={messageId} className={`text-[15px] ${title !== undefined ? 'mt-1.5 text-fg-muted' : 'text-fg'}`}>
            {message}
          </p>
        ) : null}
        {/* Side by side while both labels fit on one line each; otherwise they stack,
            full width, rather than wrap inside two tall buttons. */}
        <div className="mt-5 flex flex-wrap gap-2" data-testid="confirm-actions">
          <Button ref={cancelRef} variant="secondary" className="!min-w-fit flex-1 whitespace-nowrap" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'secondary' : 'primary'}
            className={`!min-w-fit flex-1 whitespace-nowrap ${tone === 'danger' ? 'font-semibold !text-wrong' : ''}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
