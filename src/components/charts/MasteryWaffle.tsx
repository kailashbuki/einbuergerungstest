// "130 of 310 seen", as a picture: one small square per question, strongest
// step first, the not-tried ones grey at the end. It sits beside the readiness
// gauge and is exactly as tall as the verdict plus the gauge: the squares are
// sized to fill whatever box the card's left column leaves them (measured, as
// it changes with the language and the sessions line).
//
// The seen count is the block's own heading and its link to Learn, so it costs
// no row of its own: the coloured squares ARE the seen ones. The squares are
// decoration; the key under them writes every count out in words, and each key
// row carries one sentence for assistive tech saying what the step means.

import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import type { MasteryCounts } from '@/lib/mastery';
import { Chevron } from '@/components/practice';
import { ladderTotal, type LadderStep } from './LadderBar';

/** Strongest first, in the squares and in the key. */
const ORDER: readonly LadderStep[] = ['mastered', 'familiar', 'learning', 'new'];

const FILL: Record<LadderStep, string> = {
  mastered: 'fill-ladder-mastered',
  familiar: 'fill-ladder-right',
  learning: 'fill-ladder-missed',
  new: 'fill-ladder-track',
};

const KEY: Record<LadderStep, string> = {
  mastered: 'ladder.mastered',
  familiar: 'ladder.right',
  learning: 'ladder.missed',
  new: 'ladder.notTried',
};

const SWATCH: Record<LadderStep, string> = {
  mastered: 'bg-ladder-mastered',
  familiar: 'bg-ladder-right',
  learning: 'bg-ladder-missed',
  new: 'bg-ladder-track shadow-[inset_0_0_0_1px_rgb(var(--color-fg-muted)/0.35)]',
};

export const WAFFLE_GAP = 1.5;
/** Squares never grow past this, however tall the box. */
export const WAFFLE_MAX_CELL = 9;
/** Before the box is measured (and in jsdom, which measures nothing). */
const FALLBACK_BOX = { width: 160, height: 64 };

export interface WaffleGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
}

/**
 * The column count whose squares fill `height` best without spilling over it,
 * for `n` squares across `width`. With no count that fits (a very flat box),
 * the most columns tried, so the squares only ever get smaller.
 */
export function waffleGrid(width: number, height: number, n: number, gap = WAFFLE_GAP): WaffleGrid {
  let best: WaffleGrid | null = null;
  let last: WaffleGrid | null = null;
  for (let cols = 1; cols <= Math.max(1, n); cols += 1) {
    const cell = Math.min(WAFFLE_MAX_CELL, (width - (cols - 1) * gap) / cols);
    if (cell <= 0) break;
    const rows = Math.ceil(n / cols);
    const grid = { cols, rows, cell };
    last = grid;
    const h = rows * cell + (rows - 1) * gap;
    if (h <= height + 0.01 && (best === null || cell > best.cell)) best = grid;
    if (cell < 2) break;
  }
  return best ?? last ?? { cols: 1, rows: n, cell: 1 };
}

/** `text` with the first occurrence of `count` in bold, for "**258** mastered". */
function BoldCount({ text, count }: { readonly text: string; readonly count: string }) {
  const at = text.indexOf(count);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <span className="font-semibold text-fg">{count}</span>
      {text.slice(at + count.length)}
    </>
  );
}

export function MasteryWaffle({ counts }: { readonly counts: MasteryCounts }) {
  const { t, formatNumber } = useT();
  const total = ladderTotal(counts);
  const seen = total - counts.new;

  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(FALLBACK_BOX);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const rect = entry?.contentRect;
      if (rect !== undefined && rect.width > 0 && rect.height > 0) {
        setSize((prev) =>
          prev.width === rect.width && prev.height === rect.height ? prev : { width: rect.width, height: rect.height },
        );
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const grid = waffleGrid(size.width, size.height, total);
  const pitch = grid.cell + WAFFLE_GAP;
  const svgW = grid.cols * pitch - WAFFLE_GAP;
  const svgH = grid.rows * pitch - WAFFLE_GAP;
  const cells: { step: LadderStep; i: number }[] = [];
  for (const step of ORDER) for (let k = 0; k < counts[step]; k += 1) cells.push({ step, i: cells.length });

  return (
    <section
      aria-labelledby="dash-mastery"
      className="flex min-w-[150px] flex-1 basis-[150px] flex-col"
      data-testid="mastery-waffle"
    >
      <Link
        to="/worlds"
        className="relative -my-1 flex items-center justify-between gap-2 py-1 after:absolute after:-inset-y-2 after:inset-x-0 after:content-['']"
      >
        <h3 id="dash-mastery" className="text-[13px] leading-4 text-fg-muted" data-testid="readiness-seen">
          <BoldCount text={t('dash.seen', { count: seen, total })} count={formatNumber(seen)} />
        </h3>
        <Chevron />
      </Link>
      {/* The squares take whatever height is left; drawn absolutely, so they never
          make the column taller than the gauge beside it. */}
      <div ref={box} className="relative my-1.5 min-h-[48px] flex-1" data-testid="waffle-box">
        <svg
          aria-hidden="true"
          focusable="false"
          width={svgW}
          height={svgH}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="absolute bottom-0 start-0 rtl:-scale-x-100"
          data-testid="waffle"
          data-cols={grid.cols}
        >
          {cells.map(({ step, i }) => (
            <rect
              key={i}
              data-step={step}
              x={(i % grid.cols) * pitch}
              y={Math.floor(i / grid.cols) * pitch}
              width={grid.cell}
              height={grid.cell}
              rx={Math.min(1, grid.cell / 4)}
              className={FILL[step]}
            />
          ))}
        </svg>
      </div>
      <ul className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] leading-[14px] text-fg-muted">
        {ORDER.map((step) => (
          <li key={step} data-step={step} className="flex items-center gap-1 whitespace-nowrap">
            <span aria-hidden="true" className={`h-[7px] w-[7px] shrink-0 rounded-[1.5px] ${SWATCH[step]}`} />
            <span>
              <BoldCount text={t(KEY[step], { count: counts[step] })} count={formatNumber(counts[step])} />
              <span className="sr-only">: {t(`dash.mastery.def.${step}`)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
