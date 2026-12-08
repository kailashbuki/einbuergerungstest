// Every active question at a glance: one summary bar with exact counts, then
// all 310 questions as a grid of mastery cells.
//
// FORM. The summary is a single stacked bar (parts of one whole) whose values
// are spelled out directly underneath, so no count is gated behind colour. The
// grid is CSS-grid list items, not SVG: 310 labelled list items work better for
// assistive tech than 310 SVG rects, and a div grid mirrors under `dir="rtl"`.
//
// The federal and state groups share one column count, so each question gets
// the same cell size. The previous design gave the 10 state questions cells
// five times as wide, which made 3 exam points look like half the test. The
// state group follows directly as the last row and is outlined so it stays
// distinguishable without a heading of its own.
//
// COLOUR — and why colour is not enough here. The four mastery tokens fail the
// dataviz palette validator on both surfaces (taupe reads grey; marigold↔taupe
// and mastered↔familiar fall under the ΔE floor; marigold is 2.75:1 on white).
// Those tokens belong to the design system, so the finding is discharged with
// mandatory secondary encoding: every cell carries hue + mark size (34% → 100%,
// ordered by bucket) + shape (a dot for `new`, a square once learned). The grid
// reads correctly in greyscale and under full CVD, and the counts row is the
// value table.
//
// TAP TARGETS. A cell at 20 columns inside 375px is ~14px, far below 44px, and
// there is no per-question route. Cells are inert and labelled; the card header
// links to where the questions live.

import { MASTERY_BUCKETS } from '@/lib/mastery';
import type { MasteryCounts } from '@/lib/mastery';
import { useT } from '@/i18n/useT';
import type { MasteryBucket, QuestionId } from '@/types';

interface BucketMark {
  readonly fill: string;
  /** Ordered by bucket: the mark grows as mastery grows. The non-colour channel. */
  readonly size: string;
  /** Second non-colour channel: `new` is a dot, learned buckets are squares. */
  readonly shape: string;
}

const BUCKET_MARKS: Readonly<Record<MasteryBucket, BucketMark>> = {
  // 55% in dark mode: at 40% the dot nearly vanished on the dark surface.
  new: { fill: 'bg-new/40 dark:bg-new/55', size: '34%', shape: 'rounded-full' },
  learning: { fill: 'bg-learning', size: '58%', shape: 'rounded-[1px]' },
  familiar: { fill: 'bg-familiar', size: '80%', shape: 'rounded-[1px]' },
  mastered: { fill: 'bg-mastered', size: '100%', shape: 'rounded-[1px]' },
};

/** Strongest first: the summary bar fills from the start edge with what is done. */
const SUMMARY_ORDER: readonly MasteryBucket[] = ['mastered', 'familiar', 'learning', 'new'];

export interface MasteryCell {
  readonly id: QuestionId;
  /** The number the user sees on the question itself. */
  readonly number: number;
  readonly bucket: MasteryBucket;
}

export interface MasteryGroup {
  readonly key: string;
  /** Already translated (or a proper noun, e.g. the Bundesland name). The list's accessible name. */
  readonly label: string;
  readonly cells: readonly MasteryCell[];
  /** Outline every cell, to set this group apart inside the shared grid. */
  readonly outlined?: boolean;
}

export interface MasteryOverviewProps {
  readonly groups: readonly MasteryGroup[];
  /** Already translated caption under the grid (e.g. what the outline means). */
  readonly note?: string | undefined;
  /** Grid columns shared by every group. 20 fits 375px with 2px gaps. */
  readonly columns?: number;
}

export function countBuckets(cells: readonly MasteryCell[]): MasteryCounts {
  const counts: Record<MasteryBucket, number> = { new: 0, learning: 0, familiar: 0, mastered: 0 };
  for (const cell of cells) counts[cell.bucket] += 1;
  return counts;
}

/** The legend swatch repeats the size + shape encoding so it teaches the grid. */
function BucketSwatch({ bucket }: { readonly bucket: MasteryBucket }) {
  const mark = BUCKET_MARKS[bucket];
  return (
    <span aria-hidden="true" className="flex h-3 w-3 shrink-0 items-center justify-center">
      <span className={`${mark.fill} ${mark.shape}`} style={{ inlineSize: mark.size, blockSize: mark.size }} />
    </span>
  );
}

export function MasteryOverview({ groups, note, columns = 20 }: MasteryOverviewProps) {
  const { t, formatNumber } = useT();
  const all = groups.flatMap((g) => g.cells);
  const total = all.length;
  const counts = countBuckets(all);

  return (
    <div>
      <div aria-hidden="true" className="flex h-3 w-full overflow-hidden rounded-full bg-surface">
        {SUMMARY_ORDER.map((bucket) => (
          <div
            key={bucket}
            className={BUCKET_MARKS[bucket].fill.split(' ')[0]}
            style={{ inlineSize: total > 0 ? `${(counts[bucket] / total) * 100}%` : '0%' }}
          />
        ))}
      </div>

      {/* Legend and value table in one: swatch, name, exact count. */}
      <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
        {SUMMARY_ORDER.map((bucket) => (
          <div key={bucket} className="flex flex-col-reverse items-center">
            <dt className="mt-1 flex items-center justify-center gap-1 text-[11px] text-fg-muted">
              <BucketSwatch bucket={bucket} />
              {t(`mastery.${bucket}`)}
            </dt>
            <dd className="text-lg font-semibold leading-none tabular-nums text-fg">{formatNumber(counts[bucket])}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 space-y-[2px]">
        {groups.map((group) => {
          const groupCounts = countBuckets(group.cells);
          const description = MASTERY_BUCKETS.map(
            (bucket) => `${t(`mastery.${bucket}`)}: ${formatNumber(groupCounts[bucket])}`,
          ).join(', ');
          return (
            <div key={group.key}>
              {/* 2px gaps in the surface colour separate touching cells — never a stroke. */}
              <ul
                aria-label={group.label}
                className="grid gap-[2px]"
                style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
              >
                {group.cells.map((cell) => {
                  const mark = BUCKET_MARKS[cell.bucket];
                  const label = t('a11y.masteryCell', { number: cell.number, state: t(`mastery.${cell.bucket}`) });
                  return (
                    <li
                      key={cell.id}
                      aria-label={label}
                      title={label}
                      className={`flex aspect-square items-center justify-center rounded-[2px] bg-surface ${group.outlined === true ? 'ring-1 ring-inset ring-fg/60' : ''}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`${mark.fill} ${mark.shape}`}
                        style={{ inlineSize: mark.size, blockSize: mark.size }}
                      />
                    </li>
                  );
                })}
              </ul>
              <p className="sr-only">{t('a11y.chartDescription', { description: `${group.label} — ${description}` })}</p>
            </div>
          );
        })}
      </div>

      {note !== undefined ? <p className="mt-2 text-xs text-fg-muted">{note}</p> : null}
    </div>
  );
}
