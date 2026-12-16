// "Your questions": the whole deck on the shared ladder, one row per step —
// Mastered, Right once, Missed, Not tried — each with a short bar showing its
// share of the deck and its count. The two steps there is something to do about
// link to the Learn tab that works on them.
//
// The bar is decoration; the row's label and count are its text, and each row
// also carries one sentence for assistive tech saying what the step means.

import { Link } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import type { MasteryCounts } from '@/lib/mastery';
import { Chevron } from '@/components/practice';
import { LADDER_FILL, ladderTotal, type LadderStep } from './LadderBar';

export interface MasteryOverviewProps {
  readonly counts: MasteryCounts;
}

/** Strongest first, matching the bar everywhere else. */
const ORDER: readonly LadderStep[] = ['mastered', 'familiar', 'learning', 'new'];

/** The Learn tab that works on a step, for the steps there is one. */
const TAB_FOR: Partial<Record<LadderStep, string>> = {
  learning: '/worlds#missed',
  new: '/worlds#new',
};

/** A not-tried segment has to show against the track it would otherwise be. */
const ROW_FILL: Record<LadderStep, string> = { ...LADDER_FILL, new: 'bg-fg-muted/40' };

export function MasteryOverview({ counts }: MasteryOverviewProps) {
  const { t, formatNumber } = useT();
  const total = ladderTotal(counts);

  return (
    <ul className="divide-y divide-line rounded-xl bg-surface-raised px-4">
      {ORDER.map((step) => {
        const count = counts[step];
        const share = total === 0 ? 0 : count / total;
        const to = TAB_FOR[step];
        const body = (
          <>
            <span className="min-w-0 flex-1 text-[15px] text-fg">
              {t(`mastery.${step}`)}
              <span className="sr-only">: {t(`dash.mastery.def.${step}`)}</span>
            </span>
            <span
              aria-hidden="true"
              className="relative h-1.5 w-[90px] shrink-0 overflow-hidden rounded-full bg-ladder-track"
            >
              {count > 0 ? (
                <span
                  data-testid={`share-${step}`}
                  // 1 of 310 is under a pixel; a non-empty step always shows.
                  className={`absolute inset-y-0 start-0 min-w-[6px] rounded-full ${ROW_FILL[step]}`}
                  style={{ inlineSize: `${(share * 100).toFixed(1)}%` }}
                />
              ) : null}
            </span>
            <span className="w-10 shrink-0 text-end text-[15px] tabular-nums text-fg-muted">{formatNumber(count)}</span>
            {/* Every row keeps the chevron's width, so the counts line up. */}
            <span className="w-4 shrink-0">{to !== undefined && count > 0 ? <Chevron /> : null}</span>
          </>
        );
        return (
          <li key={step} data-step={step}>
            {to !== undefined && count > 0 ? (
              <Link to={to} className="flex min-h-touch items-center gap-3 py-2">
                {body}
              </Link>
            ) : (
              <div className="flex min-h-touch items-center gap-3 py-2">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
