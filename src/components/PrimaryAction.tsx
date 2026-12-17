// The one primary action a screen offers: full-width, two lines, arrow at the
// inline end. Dashboard and Learn both use it, so "review what is due" looks and
// reads the same wherever it appears, and starts the same drill.

import { Link } from 'react-router-dom';
import { useT, type UseTResult } from '@/i18n/useT';
import { DEFAULT_DRILL_SIZE } from '@/lib/scheduler';
import { drillHref } from '@/components/practice';

/** Rough pace for the time estimates on the action button. */
const SECONDS_PER_QUESTION = 30;

export function minutesFor(questions: number): number {
  return Math.max(1, Math.round((questions * SECONDS_PER_QUESTION) / 60));
}

export interface PrimaryActionProps {
  readonly to: string;
  readonly label: string;
  readonly detail: string;
}

export function PrimaryAction({ to, label, detail }: PrimaryActionProps) {
  return (
    <Link
      to={to}
      className="flex min-h-touch items-center justify-between gap-3 rounded-xl bg-accent-fill px-4 py-3 text-accent-fill-fg"
    >
      <span className="min-w-0">
        <span className="block text-base font-semibold">{label}</span>
        <span className="block text-xs opacity-90">{detail}</span>
      </span>
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
        focusable="false"
        className="h-5 w-5 shrink-0 rtl:-scale-x-100"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path d="M4 10h11m-4-4 4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Link>
  );
}

/**
 * The dashboard's form of the same action: a plain full-width button, the
 * label and, under it in the same button, the detail ("10 now · 56 more
 * waiting after this"). Inside rather than as a caption, so it reads as part
 * of what the button does; the link's name starts with the label.
 */
export function ActionButton({ to, label, detail }: PrimaryActionProps) {
  return (
    <Link
      to={to}
      className="flex min-h-[50px] flex-col items-center justify-center rounded-xl bg-accent-fill px-4 py-2.5 text-center text-accent-fill-fg"
    >
      <span className="block text-[17px] font-semibold leading-snug">{label}</span>
      <span className="block text-[13px] leading-snug opacity-90" data-testid="action-detail">
        {detail}
      </span>
    </Link>
  );
}

/**
 * "Review due questions": one drill of {@link DEFAULT_DRILL_SIZE}, with the
 * rest of the backlog stated. `now` and `waiting` split `due` the same way
 * `nextAction` does.
 */
export function reviewActionProps(t: UseTResult['t'], due: number): PrimaryActionProps {
  const now = Math.min(due, DEFAULT_DRILL_SIZE);
  const waiting = due - now;
  return {
    to: drillHref('due', DEFAULT_DRILL_SIZE),
    label: t('dash.next.review'),
    detail:
      waiting > 0
        ? t('dash.next.reviewWaiting', { count: now, waiting })
        : t('dash.next.reviewDetail', { count: now, minutes: minutesFor(now) }),
  };
}

/** The review action on its own, for screens other than the dashboard. */
export function ReviewAction({ due }: { readonly due: number }) {
  const { t } = useT();
  if (due === 0) return null;
  return (
    <div data-testid="review-card">
      <PrimaryAction {...reviewActionProps(t, due)} />
    </div>
  );
}
