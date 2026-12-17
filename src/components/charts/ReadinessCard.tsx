// The dashboard's hero, in two tiers:
//   1. the heading: whether the user would pass, in words (see `outlookFor`);
//   2. the score behind that verdict, in whole questions, inside a half-circle
//      gauge from 0 to the exam's 33 with the pass zone tinted and a tick at
//      the mark, so "how far above or below 17" is a distance you can see; then
//      how many questions have been seen and, while not ready, how many
//      sessions to go. Once ready the heading
//      already says so, and "You are ready now" would only repeat it;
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

// The gauge's geometry, in SVG units (one per CSS pixel).
const G_W = 220;
const G_H = 134;
const G_R = 84;
const G_STROKE = 14;
const G_CX = G_W / 2;
const G_CY = 112;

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
function gaugeTick(value: number, outOf: number): { x1: string; y1: string; x2: string; y2: string } {
  const inner = gaugePoint(value, outOf, G_R - G_STROKE / 2 - 3);
  const outer = gaugePoint(value, outOf, G_R + G_STROKE / 2 + 3);
  return { x1: inner.x.toFixed(1), y1: inner.y.toFixed(1), x2: outer.x.toFixed(1), y2: outer.y.toFixed(1) };
}

/** Where the "17 needed" label starts: just past the tick's outer end, inline-start-relative. */
function gaugeLabelX(value: number, outOf: number): number {
  return Math.round(gaugePoint(value, outOf, G_R + G_STROKE / 2 + 3).x + 4);
}

export interface ReadinessCardProps {
  readonly readiness: Readiness;
  /** From `estimatedSessionsToReady`; `null` when already ready or not estimable. */
  readonly sessionsToReady: number | null;
  /** Questions answered at least once, of `deckSize`. */
  readonly seen: number;
  readonly deckSize: number;
}

export function ReadinessCard({ readiness, sessionsToReady, seen, deckSize }: ReadinessCardProps) {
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
      {/* "Would I pass?", answered in words; the ring and lines below give the score behind it. */}
      <h2 id="dash-readiness" data-outlook={outlook} className="text-[22px] font-bold leading-snug text-fg">
        {outlookText}
      </h2>
      {/* A half-circle meter from 0 to 33: the pass zone from the mark up tinted,
          filled to the expected score, a tick at the mark, the score inside.
          Decorative to assistive tech: the sentence at the end of the card says it all. */}
      <div aria-hidden="true" className="relative mx-auto mt-1 h-[150px] w-[220px]" data-testid="readiness-gauge">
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
        <span
          className="absolute whitespace-nowrap text-[12px] font-semibold leading-4 text-fg"
          style={{ insetInlineStart: gaugeLabelX(passMark, outOf), top: 0 }}
          data-testid="readiness-needed"
        >
          {neededText}
        </span>
        <span className="absolute inset-x-0 top-[78px] text-center leading-none" data-testid="readiness-expected">
          <span className="block text-[40px] font-bold tabular-nums text-fg">{formatNumber(whole)}</span>
          <span className="mt-1 block text-[13px] text-fg-muted">
            {t('dash.gauge.of', { total: formatNumber(outOf) })}
          </span>
        </span>
        <span
          className="absolute bottom-0 text-[12px] tabular-nums text-fg-muted"
          style={{ insetInlineStart: G_CX - G_R - 4 }}
        >
          {formatNumber(0)}
        </span>
        <span
          className="absolute bottom-0 text-[12px] tabular-nums text-fg-muted"
          style={{ insetInlineEnd: G_W - G_CX - G_R - 8 }}
        >
          {formatNumber(outOf)}
        </span>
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
