// "Where your points are": the few areas worth the most exam points, each one
// tap from its drill.
//
// FORM. Comparing magnitude across long-named rows is a horizontal bar per row,
// built from HTML so every row is a real 44px link and the whole list mirrors
// under `dir="rtl"`. Bar length encodes *points to gain*, scaled to the largest
// row; the value is direct-labelled ("+2.6"), because the number is what the
// user acts on and the rows are their own table view.
//
// COLOUR. One series, one hue: the accent token, with the same token at 10% as
// the track. The nemesis/flagged tag is spelled out, never colour-only.

import { Link } from 'react-router-dom';
import { useT } from '@/i18n/useT';

export interface FocusRow {
  readonly key: string;
  /** Already translated. */
  readonly label: string;
  /** Already translated second line, e.g. "171 questions · 48% strong". */
  readonly detail: string;
  /** Expected exam points if every question in the row were mastered. */
  readonly gain: number;
  readonly to: string;
  /** Already translated tag for the non-topic rows (nemesis, flagged). */
  readonly tag?: string | undefined;
}

export interface FocusListProps {
  readonly rows: readonly FocusRow[];
  /** Shown instead of the list when there is nothing left to gain. */
  readonly emptyText: string;
}

function Chevron() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4 shrink-0 text-fg-muted rtl:-scale-x-100"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path d="m8 5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function FocusList({ rows, emptyText }: FocusListProps) {
  const { t, formatNumber, formatList } = useT();
  if (rows.length === 0) return <p className="text-sm text-fg-muted">{emptyText}</p>;

  const max = Math.max(...rows.map((r) => r.gain));
  const points = (gain: number) => formatNumber(gain, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  return (
    <>
      <ul className="-my-1 divide-y divide-line">
        {rows.map((row) => (
          <li key={row.key}>
            <Link
              to={row.to}
              aria-label={t('dash.focus.rowLabel', { label: row.label, points: points(row.gain) })}
              className="flex min-h-touch items-center gap-3 py-2.5"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-fg">{row.label}</span>
                  {row.tag !== undefined ? (
                    <span className="shrink-0 rounded bg-wrong/10 px-1.5 text-[11px] font-medium text-wrong">{row.tag}</span>
                  ) : null}
                </span>
                <span aria-hidden="true" className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-accent/10">
                  <span
                    className="block h-full rounded-full bg-accent"
                    style={{ inlineSize: `${max > 0 ? (row.gain / max) * 100 : 0}%` }}
                  />
                </span>
                <span className="mt-1 block text-xs text-fg-muted">{row.detail}</span>
              </span>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-fg">
                {t('dash.focus.points', { points: points(row.gain) })}
              </span>
              <Chevron />
            </Link>
          </li>
        ))}
      </ul>
      <p className="sr-only">
        {t('a11y.chartDescription', {
          description: formatList(rows.map((r) => `${r.label}: ${t('dash.focus.points', { points: points(r.gain) })}`)),
        })}
      </p>
    </>
  );
}
