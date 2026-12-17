// "Your 310 questions", compact: one stacked bar of the whole deck on the
// question ladder, strongest first, and a legend with each step's count. It
// sits beside the readiness gauge on the dashboard.
//
// The bar is decoration (see `LadderBar`); the legend is the text, and each
// row carries one sentence for assistive tech saying what the step means. The
// heading links to Learn, where every step has its own practice set.

import { Link } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import type { MasteryCounts } from '@/lib/mastery';
import { Chevron } from '@/components/practice';
import { LADDER_FILL, LadderBar, ladderTotal, type LadderStep } from './LadderBar';

/** Strongest first, matching the bar. */
const ORDER: readonly LadderStep[] = ['mastered', 'familiar', 'learning', 'new'];

export function MasteryMix({ counts }: { readonly counts: MasteryCounts }) {
  const { t, formatNumber } = useT();
  const total = ladderTotal(counts);
  return (
    <section aria-labelledby="dash-mastery" className="min-w-[150px] flex-1" data-testid="mastery-mix">
      <Link
        to="/worlds"
        className="relative -my-1 flex items-center justify-between gap-2 py-1 after:absolute after:-inset-y-2 after:inset-x-0 after:content-['']"
      >
        <h3 id="dash-mastery" className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
          {t('dash.mastery.title', { total: formatNumber(total) })}
        </h3>
        <Chevron />
      </Link>
      <div className="mt-1.5">
        <LadderBar counts={counts} testId="mastery-bar" />
      </div>
      <ul className="mt-2 space-y-0.5">
        {ORDER.map((step) => (
          <li key={step} data-step={step} className="flex items-center gap-2 text-[13px] leading-5">
            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-sm ${LADDER_FILL[step]}`} />
            <span className="min-w-0 flex-1 text-fg">
              {t(`mastery.${step}`)}
              <span className="sr-only">: {t(`dash.mastery.def.${step}`)}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-fg">{formatNumber(counts[step])}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
