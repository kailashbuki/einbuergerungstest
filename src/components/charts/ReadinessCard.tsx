// The dashboard's hero, in two columns of one height,
// under the question it answers, "Would you pass today?", headed like the
// page's other groups:
//   - left, whether the user would pass, in a word or two (see `outlookFor`;
//     the full sentence goes to assistive tech), the sessions to go while not
//     ready, and the score behind the verdict in whole questions, inside a
//     half-circle gauge from 0 to the exam's 33 with the pass zone tinted and a
//     tick at the mark, so "how far above or below 17" is a distance you see;
//   - right, the whole deck as squares on the question ladder, headed by how
//     many have been seen (see `MasteryWaffle`), sized to the left column.
//
// No last mock here: the mock history further down lists it first, and a
// failed mock beside "Very likely to pass" only read as a contradiction.
//
// WHY NO PERCENTAGE. The pass chance rests on hand-set per-question
// probabilities nothing has calibrated against real exams; "99%" claims a
// precision the model does not have. It shows only as the heading's words.
//
// The caller owns the empty state: with nothing answered the engine still
// returns a blind-guess score, and that must never be shown as a prediction.

import { useT } from '@/i18n/useT';
import type { MasteryCounts } from '@/lib/mastery';
import { MasteryWaffle } from './MasteryWaffle';
import { isPredictedToPass, outlookFor, type Readiness } from '@/lib/readiness';

/**
 * The expected score in whole questions. Rounded, except that a score under
 * the pass mark never rounds up onto it: "about 17 right · 17 needed" over a
 * 16.6 would claim a pass the chance beside it does not.
 */
export function wholeScore(score: number, passMark: number): number {
  const rounded = Math.round(score);
  return score < passMark ? Math.min(rounded, passMark - 1) : rounded;
}

// The gauge's geometry, in SVG units (one per CSS pixel). The arc is as wide
// as the box allows and its top (the tick's outer end) touches the box's top
// edge: no band above it, and the mark's label sits inside the arc, under the
// tick, where the half-circle would otherwise leave a hollow.
const G_W = 150;
const G_R = 66;
const G_STROKE = 11;
const G_TICK_OVERHANG = 3;
const G_CX = G_W / 2;
/** The tick's outer end, plus its round cap, just inside the top edge. */
const G_CY = G_R + G_STROKE / 2 + G_TICK_OVERHANG + 1.5;
/** The SVG ends just under the arc's round feet. */
const G_H = Math.ceil(G_CY + G_STROKE / 2 + 1);
/** Room under the SVG for the 0 and 33 below the arc's two ends. */
const G_END_LABELS = 12;

/** The point on the gauge's arc for `value` of `outOf`: 0 at the left end, `outOf` at the right. */
export function gaugePoint(value: number, outOf: number, radius = G_R): { x: number; y: number } {
  const angle = Math.PI * (1 - Math.min(1, Math.max(0, value / outOf)));
  return { x: G_CX + radius * Math.cos(angle), y: G_CY - radius * Math.sin(angle) };
}

/** The arc from `from` to `to` (of `outOf`), clockwise over the top. */
export function gaugeArc(from: number, to: number, outOf: number): string {
  const a = gaugePoint(from, outOf);
  const b = gaugePoint(to, outOf);
  return `M${a.x.toFixed(1)},${a.y.toFixed(1)} A${G_R},${G_R} 0 0 1 ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
}

/** A short radial tick across the arc at `value`. */
export function gaugeTick(value: number, outOf: number): { x1: string; y1: string; x2: string; y2: string } {
  const inner = gaugePoint(value, outOf, G_R - G_STROKE / 2 - G_TICK_OVERHANG);
  const outer = gaugePoint(value, outOf, G_R + G_STROKE / 2 + G_TICK_OVERHANG);
  return { x1: inner.x.toFixed(1), y1: inner.y.toFixed(1), x2: outer.x.toFixed(1), y2: outer.y.toFixed(1) };
}

/** Where the "17 needed" label's top sits: just under the tick's inner end, inside the arc. */
export function gaugeLabelTop(value: number, outOf: number): number {
  return Math.round(gaugePoint(value, outOf, G_R - G_STROKE / 2 - G_TICK_OVERHANG).y + 3);
}

export interface ReadinessCardProps {
  readonly readiness: Readiness;
  /** From `estimatedSessionsToReady`; `null` when already ready or not estimable. */
  readonly sessionsToReady: number | null;
  /** The whole deck on the question ladder, drawn beside the gauge; its seen count heads it. */
  readonly counts: MasteryCounts;
}

export function ReadinessCard({ readiness, sessionsToReady, counts }: ReadinessCardProps) {
  const { t, formatNumber } = useT();
  const { score, outOf, passMark, passChance } = readiness;
  // The same "ready" as the heading and the sessions-to-ready line.
  const ready = isPredictedToPass(passChance);

  const whole = wholeScore(score, passMark);
  const outlook = outlookFor(passChance);
  const outlookText = t(`dash.outlook.${outlook}`);
  const rightText = t('dash.hero.right', {
    score: formatNumber(whole),
    total: formatNumber(outOf),
  });
  const neededText = t('dash.hero.needed', { mark: formatNumber(passMark) });
  const expectedText = `${rightText} · ${neededText}`;

  const toReadyText = ready
    ? null
    : sessionsToReady !== null
      ? t('dash.verdict.toGo', { count: sessionsToReady })
      : t('dash.timeToReady.unknown');

  return (
    // Named by the question and its answer together: "Would you pass today? Very likely to pass".
    <section aria-labelledby="dash-readiness-question dash-readiness">
      {/* The question the verdict answers, headed like every other group on the page. */}
      <div className="flex min-h-[36px] items-end px-4 pb-1.5">
        <h2 id="dash-readiness-question" className="text-[13px] font-medium uppercase tracking-wide text-fg-muted">
          {t('dash.readiness.question')}
        </h2>
      </div>
      <div className="rounded-xl bg-surface-raised p-4">
        {/* Two columns of one height: the verdict and the gauge on the left; the
          deck as squares on the right, sized to fill exactly that height. On a
          phone too narrow for both, the squares wrap under the gauge. */}
        <div className="flex flex-wrap gap-x-3.5 gap-y-3">
          {/* As wide as the gauge, or as the verdict's longest word if that is wider. */}
          <div className="flex w-min min-w-[150px] shrink-0 flex-col" data-testid="readiness-left">
            {/* "Would I pass?", in a word or two; the full sentence for assistive tech. */}
            <h3 id="dash-readiness" data-outlook={outlook} className="text-[22px] font-bold leading-[26px] text-fg">
              <span aria-hidden="true">{t(`dash.verdict.${outlook}`)}</span>
              <span className="sr-only">{outlookText}</span>
            </h3>
            {toReadyText !== null ? (
              <p className="text-[12px] leading-4 text-fg-muted" data-testid="readiness-to-ready">
                {toReadyText}
              </p>
            ) : null}
            {/* A half-circle meter from 0 to 33: the pass zone from the mark up tinted,
              filled to the expected score, a tick at the mark, the mark's label and the score inside.
              Decorative to assistive tech: the sentence at the end of the card says it all. */}
            <div aria-hidden="true" className="h-1.5 shrink-0" />
            <div
              aria-hidden="true"
              className="relative mx-auto mt-auto w-[150px] shrink-0"
              style={{ height: G_H + G_END_LABELS }}
              data-testid="readiness-gauge"
            >
              {/* Mirrored right-to-left, like every other progress shape in the app. */}
              <svg
                viewBox={`0 0 ${G_W} ${G_H}`}
                width={G_W}
                height={G_H}
                focusable="false"
                className="rtl:-scale-x-100"
              >
                <path
                  d={gaugeArc(0, outOf, outOf)}
                  fill="none"
                  strokeWidth={G_STROKE}
                  strokeLinecap="round"
                  className="stroke-line"
                />
                <path
                  d={gaugeArc(passMark, outOf, outOf)}
                  fill="none"
                  strokeWidth={G_STROKE}
                  strokeLinecap="round"
                  className="stroke-correct/15"
                  data-testid="readiness-zone"
                />
                {whole > 0 ? (
                  <path
                    d={gaugeArc(0, whole, outOf)}
                    fill="none"
                    strokeWidth={G_STROKE}
                    strokeLinecap="round"
                    className={ready ? 'stroke-correct' : 'stroke-accent'}
                    data-testid="readiness-fill"
                  />
                ) : null}
                <line
                  {...gaugeTick(passMark, outOf)}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  className="stroke-fg"
                  data-testid="readiness-tick"
                />
              </svg>
              {/* Inside the arc, the mark's label under its tick, then the score and what it is out of. */}
              <span
                className="absolute inset-x-0 text-center"
                style={{ top: gaugeLabelTop(passMark, outOf) }}
                data-testid="readiness-inner"
              >
                <span
                  className="block whitespace-nowrap text-[11px] font-semibold leading-[13px] text-fg"
                  data-testid="readiness-needed"
                >
                  {neededText}
                </span>
                <span className="block leading-none" data-testid="readiness-expected">
                  <span className="mt-0.5 block text-[34px] font-bold tabular-nums text-fg">{formatNumber(whole)}</span>
                  <span className="mt-0.5 block text-[11px] text-fg-muted">
                    {t('dash.gauge.of', { total: formatNumber(outOf) })}
                  </span>
                </span>
              </span>
              <span
                className="absolute bottom-0 w-5 text-center text-[10.5px] leading-3 tabular-nums text-fg-muted"
                style={{ insetInlineStart: G_CX - G_R - 10 }}
              >
                {formatNumber(0)}
              </span>
              <span
                className="absolute bottom-0 w-5 text-center text-[10.5px] leading-3 tabular-nums text-fg-muted"
                style={{ insetInlineEnd: G_W - G_CX - G_R - 10 }}
              >
                {formatNumber(outOf)}
              </span>
            </div>
          </div>
          <MasteryWaffle counts={counts} />
        </div>

        <p className="sr-only">{t('a11y.chartDescription', { description: `${outlookText}. ${expectedText}.` })}</p>
      </div>
    </section>
  );
}
