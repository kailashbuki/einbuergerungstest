// How far through the deck the learner is: one ladder bar per question group
// (federal, then the user's Bundesland), each headed by "93 of 300 mastered",
// plus a legend that names every step, says what it takes to be on it, counts
// it, and — for the two steps there is something to do about — links to the
// drill that works on exactly those questions.
//
// The bar is the shared `LadderBar`, so this card, the Drill topic rows and the
// Worlds levels all draw progress the same way with the same words. There is no
// separate "seen" figure: the filled part of the bar is what has been seen.

import { Link } from 'react-router-dom';
import { drillHref } from '@/components/practice';
import { DEFAULT_DRILL_SIZE } from '@/lib/scheduler';
import { useT } from '@/i18n/useT';
import type { MasteryCounts } from '@/lib/mastery';
import { LADDER_FILL, LadderBar, ladderTotal, type LadderStep } from './LadderBar';

export interface MasteryGroup {
  readonly key: string;
  /** Already translated, e.g. "Federal questions" / "Berlin questions". */
  readonly label: string;
  readonly counts: MasteryCounts;
}

export interface MasteryOverviewProps {
  readonly groups: readonly MasteryGroup[];
}

/** Strongest first, matching the bar. */
const ORDER: readonly LadderStep[] = ['mastered', 'familiar', 'learning', 'new'];

/** The steps a drill can work on directly, and the drill that does it. */
const DRILL_FOR: Partial<
  Record<LadderStep, { readonly scope: string; readonly label: string; readonly labelSome: string }>
> = {
  learning: { scope: 'missed', label: 'dash.mastery.drillMissed', labelSome: 'dash.mastery.drillMissedSome' },
  new: { scope: 'new', label: 'dash.mastery.drillNew', labelSome: 'dash.mastery.drillNewSome' },
};

export function MasteryOverview({ groups }: MasteryOverviewProps) {
  const { t, formatNumber } = useT();

  const overall: MasteryCounts = {
    new: groups.reduce((n, g) => n + g.counts.new, 0),
    learning: groups.reduce((n, g) => n + g.counts.learning, 0),
    familiar: groups.reduce((n, g) => n + g.counts.familiar, 0),
    mastered: groups.reduce((n, g) => n + g.counts.mastered, 0),
  };

  return (
    <div>
      <ul className="space-y-4">
        {groups.map((group) => {
          const description = ORDER.map(
            (step) => `${t(`mastery.${step}`)}: ${formatNumber(group.counts[step])}`,
          ).join(', ');
          return (
            <li key={group.key} data-testid={`mastery-group-${group.key}`}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium text-fg">{group.label}</span>
                <span className="shrink-0 text-sm tabular-nums text-fg-muted">
                  {t('dash.mastery.masteredOf', {
                    count: formatNumber(group.counts.mastered),
                    total: formatNumber(ladderTotal(group.counts)),
                  })}
                </span>
              </div>
              <div className="mt-1.5">
                <LadderBar counts={group.counts} />
              </div>
              <p className="sr-only">{t('a11y.chartDescription', { description: `${group.label} — ${description}` })}</p>
            </li>
          );
        })}
      </ul>

      {/* Legend, value table and glossary in one. Rows are compact and all the
          same height; a linked count keeps a full touch target through an
          invisible hit area that overhangs the row instead of growing it. */}
      <dl className="mt-4 space-y-1.5 border-t border-line pt-2.5">
        {ORDER.map((step) => {
          const drill = DRILL_FOR[step];
          const count = overall[step];
          return (
            <div key={step} data-step={step} className="flex min-h-7 items-center gap-2 text-xs">
              <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-sm ${LADDER_FILL[step]}`} />
              <dt className="w-24 shrink-0 font-medium text-fg">{t(`mastery.${step}`)}</dt>
              <dd className="min-w-0 flex-1 leading-tight text-fg-muted">{t(`dash.mastery.def.${step}`)}</dd>
              <dd className="shrink-0 text-end font-semibold tabular-nums text-fg">
                {drill !== undefined && count > 0 ? (
                  <Link
                    to={drillHref(drill.scope, DEFAULT_DRILL_SIZE)}
                    // One drill is DEFAULT_DRILL_SIZE questions; say so rather
                    // than promise all of them.
                    aria-label={
                      count > DEFAULT_DRILL_SIZE
                        ? t(drill.labelSome, { now: formatNumber(DEFAULT_DRILL_SIZE), count: formatNumber(count) })
                        : t(drill.label, { count: formatNumber(count) })
                    }
                    className="relative inline-flex items-center gap-0.5 text-accent after:absolute after:-inset-x-3 after:-inset-y-2.5 after:content-['']"
                  >
                    {formatNumber(count)}
                    <span aria-hidden="true" className="rtl:-scale-x-100">›</span>
                  </Link>
                ) : (
                  formatNumber(count)
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
