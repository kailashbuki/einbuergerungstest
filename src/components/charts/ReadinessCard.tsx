// The dashboard's hero, in two tiers:
//   1. the heading: whether the user would pass, in words (see `outlookFor`);
//   2. the score behind that verdict, in whole questions, inside a half-circle
//      gauge from 0 to the exam's 33 with the pass zone tinted and a tick at
//      the mark, so "how far above or below 17" is a distance you can see; then
//      how many questions have been seen and, while not ready, how many
//      sessions to go. Once ready the heading
//      already says so, and "You are ready now" would only repeat it;
// Beside the gauge, the whole deck on the question ladder (see `MasteryMix`):
// where the questions stand, next to what that adds up to.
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
import { MasteryMix } from './MasteryMix';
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
  /** Questions answered at least once, of `deckSize`. */
  readonly seen: number;
  readonly deckSize: number;
  /** The whole deck on the question ladder, shown beside the gauge. */
  readonly counts: MasteryCounts;
}

export function ReadinessCard({ readiness, sessionsToReady, seen, deckSize, counts }: ReadinessCardProps) {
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
      ? t('dash.hero.sessions', { count: sessionsToReady })
      : t('dash.timeToReady.unknown');

  return (
    <section aria-labelledby="dash-readiness" className="rounded-xl bg-surface-raised p-4">
      {/* "Would I pass?", answered in words; the gauge below gives the score behind it. */}
      <h2 id="dash-readiness" data-outlook={outlook} className="text-[22px] font-bold leading-snug text-fg">
        {outlookText}
      </h2>
      {/* A half-circle meter from 0 to 33: the pass zone from the mark up tinted,
          filled to the expected score, a tick at the mark, the mark's label and the score inside.
          Decorative to assistive tech: the sentence at the end of the card says it all. */}
      {/* The gauge and the question mix side by side; on a phone too narrow for both,
          the mix wraps under the gauge rather than squeezing its legend, and the gauge
          centres on its own line (side by side, the mix's flex-1 leaves nothing to centre). */}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-3">
        <div
          aria-hidden="true"
          className="relative w-[150px] shrink-0"
          style={{ height: G_H + G_END_LABELS }}
          data-testid="readiness-gauge"
        >
          {/* Mirrored right-to-left, like every other progress shape in the app. */}
          <svg viewBox={`0 0 ${G_W} ${G_H}`} width={G_W} height={G_H} focusable="false" className="rtl:-scale-x-100">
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
        <MasteryMix counts={counts} />
      </div>

      <p className="mt-2.5 text-[13px] text-fg-muted" data-testid="readiness-seen">
        {/* Seen = answered at least once: everything but the "not tried" step. */}
        {t('dash.seen', { count: seen, total: deckSize })}
        {toReadyText !== null ? (
          <>
            {' · '}
            <span data-testid="readiness-to-ready">{toReadyText}</span>
          </>
        ) : null}
      </p>

      <p className="sr-only">{t('a11y.chartDescription', { description: `${outlookText}. ${expectedText}.` })}</p>
    </section>
  );
}
