// How much of the deck is learned: one bar per question group (federal, then
// the user's Bundesland), each headed by "93 of 300 mastered", plus a legend
// that says in words what every level means.
//
// FORM. Parts of one whole per group, so a stacked bar per group — not a grid
// of 310 cells. The grid this replaced asked the reader to count coloured
// squares and to decode an outlined "last row" from a caption; neither answered
// "how am I doing?". The headline number answers it, the bar shows the rest of
// the split, and the Worlds screen keeps per-question detail.
//
// COLOUR is never the only channel: every level is named, counted and defined
// in the legend, and the headline states the number that matters as text. The
// four mastery tokens fail the dataviz palette validator (taupe reads grey;
// marigold↔taupe and mastered↔familiar sit under the ΔE floor), so the bar is
// supporting detail and the words carry the meaning. Segments run strongest
// first from the inline-start edge, and the bar is built from HTML, so it
// mirrors under `dir="rtl"` on its own.

import { useT } from '@/i18n/useT';
import type { MasteryCounts } from '@/lib/mastery';
import type { MasteryBucket } from '@/types';

const BUCKET_FILL: Readonly<Record<MasteryBucket, string>> = {
  mastered: 'bg-mastered',
  familiar: 'bg-familiar',
  learning: 'bg-learning',
  // 55% in dark mode: at 40% the segment nearly vanished on the dark surface.
  new: 'bg-new/40 dark:bg-new/55',
};

/** Strongest first: the bar fills from the start edge with what is done. */
const ORDER: readonly MasteryBucket[] = ['mastered', 'familiar', 'learning', 'new'];

export interface MasteryGroup {
  readonly key: string;
  /** Already translated, e.g. "Federal questions" / "Berlin questions". */
  readonly label: string;
  readonly counts: MasteryCounts;
}

export interface MasteryOverviewProps {
  readonly groups: readonly MasteryGroup[];
}

function totalOf(counts: MasteryCounts): number {
  return counts.new + counts.learning + counts.familiar + counts.mastered;
}

function MasteryBar({ counts }: { readonly counts: MasteryCounts }) {
  const total = totalOf(counts);
  return (
    <div aria-hidden="true" className="flex h-3 w-full gap-px overflow-hidden rounded-full bg-surface">
      {ORDER.map((bucket) =>
        counts[bucket] > 0 ? (
          <div
            key={bucket}
            data-bucket={bucket}
            className={BUCKET_FILL[bucket]}
            style={{ inlineSize: `${(counts[bucket] / total) * 100}%` }}
          />
        ) : null,
      )}
    </div>
  );
}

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
          const total = totalOf(group.counts);
          const description = ORDER.map(
            (bucket) => `${t(`mastery.${bucket}`)}: ${formatNumber(group.counts[bucket])}`,
          ).join(', ');
          return (
            <li key={group.key}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium text-fg">{group.label}</span>
                <span className="shrink-0 text-sm tabular-nums text-fg-muted">
                  {t('dash.mastery.masteredOf', {
                    count: formatNumber(group.counts.mastered),
                    total: formatNumber(total),
                  })}
                </span>
              </div>
              <div className="mt-1.5">
                <MasteryBar counts={group.counts} />
              </div>
              <p className="sr-only">{t('a11y.chartDescription', { description: `${group.label} — ${description}` })}</p>
            </li>
          );
        })}
      </ul>

      {/* Legend, value table and glossary in one: what each colour is, how many
          questions are in it, and what it takes to get there. */}
      <dl className="mt-4 space-y-2 border-t border-line pt-3">
        {ORDER.map((bucket) => (
          <div key={bucket} className="flex items-start gap-2 text-xs">
            <span aria-hidden="true" className={`mt-0.5 h-3 w-3 shrink-0 rounded-sm ${BUCKET_FILL[bucket]}`} />
            <dt className="w-20 shrink-0 font-medium text-fg">
              {t(`mastery.${bucket}`)}{' '}
              <span className="tabular-nums text-fg-muted">{formatNumber(overall[bucket])}</span>
            </dt>
            <dd className="min-w-0 text-fg-muted">{t(`dash.mastery.def.${bucket}`)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
