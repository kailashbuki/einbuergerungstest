// The dashboard's hero: the chance of passing the real exam today, as a ring
// and a percentage, with the whole-number score it comes from underneath.
//
// WHY A CHANCE. "30.6 of 33" asks the reader to know that 17 passes and to
// make sense of a fraction of a question. "98% chance to pass" answers the
// question they have. Near the pass mark it stays honest: a predicted 17.2
// reads as roughly even odds, not as "would pass".
//
// FORM. A single ratio against a limit is a meter. The ring is decorative
// (aria-hidden); the same facts are a progressbar and a sentence for assistive
// tech. The band is the page title, so it is not repeated here.
//
// The caller owns the empty state: with nothing answered the engine still
// returns a blind-guess score, and that must never be shown as a prediction.

import { useT } from '@/i18n/useT';
import type { Readiness, ReadinessBand } from '@/lib/readiness';
import type { MockResult } from '@/types';

const READY_BANDS: readonly ReadinessBand[] = ['ready', 'solid'];

/** Never "0%" or "100%": the model is an estimate, and the exam is a draw. */
const MIN_SHOWN = 0.01;
const MAX_SHOWN = 0.99;

/**
 * The expected score in whole questions. Rounded, except that a score under
 * the pass mark never rounds up onto it: "about 17 right · 17 needed" over a
 * 16.6 would claim a pass the chance beside it does not.
 */
export function wholeScore(score: number, passMark: number): number {
  const rounded = Math.round(score);
  return score < passMark ? Math.min(rounded, passMark - 1) : rounded;
}

const RING = 84;
const STROKE = 9;
const R = (RING - STROKE) / 2;
const C = 2 * Math.PI * R;

function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export interface ReadinessCardProps {
  readonly readiness: Readiness;
  /** From `estimatedSessionsToReady`; `null` when already ready or not estimable. */
  readonly sessionsToReady: number | null;
  /** Most recent mock taken in the active Bundesland, if any. */
  readonly lastMock: MockResult | undefined;
}

export function ReadinessCard({ readiness, sessionsToReady, lastMock }: ReadinessCardProps) {
  const { t, formatNumber, formatPercent } = useT();
  const { score, outOf, passMark, band, passChance } = readiness;
  const ready = READY_BANDS.includes(band);

  const fraction = clampFraction(passChance);
  const shown = Math.min(MAX_SHOWN, Math.max(MIN_SHOWN, fraction));
  const chanceText = formatPercent(shown);
  const chanceLabel = t('dash.hero.chance');
  const expectedText = t('dash.hero.expected', {
    score: formatNumber(wholeScore(score, passMark)),
    total: formatNumber(outOf),
    mark: formatNumber(passMark),
  });

  const toReadyText =
    sessionsToReady !== null
      ? t('dash.hero.sessions', { count: formatNumber(sessionsToReady) })
      : ready
        ? t('dash.timeToReady.ready')
        : t('dash.timeToReady.unknown');

  return (
    <section aria-labelledby="dash-readiness" className="rounded-xl bg-surface-raised p-4">
      <h2 id="dash-readiness" className="sr-only">
        {t('dash.readiness.predicted')}
      </h2>
      <div className="flex items-center gap-4">
        <svg
          width={RING}
          height={RING}
          viewBox={`0 0 ${RING} ${RING}`}
          aria-hidden="true"
          focusable="false"
          className="shrink-0 -rotate-90"
          data-testid="readiness-ring"
        >
          <circle cx={RING / 2} cy={RING / 2} r={R} fill="none" strokeWidth={STROKE} className="stroke-line" />
          {fraction > 0 ? (
            <circle
              cx={RING / 2}
              cy={RING / 2}
              r={R}
              fill="none"
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`${(C * fraction).toFixed(1)} ${C.toFixed(1)}`}
              className={ready ? 'stroke-correct' : 'stroke-accent'}
              data-testid="readiness-arc"
            />
          ) : null}
        </svg>

        <div className="min-w-0">
          {/* Visually a hero figure; the progressbar below carries it for assistive tech. */}
          <p aria-hidden="true" data-testid="readiness-chance">
            <span className="text-[34px] font-bold leading-none tabular-nums text-fg">{chanceText}</span>
            <span className="ms-1.5 text-[15px] font-medium text-fg-muted">{chanceLabel}</span>
          </p>
          <p className="mt-1.5 text-[13px] tabular-nums text-fg" data-testid="readiness-expected">
            {expectedText}
          </p>
          <p className="mt-0.5 text-[13px] text-fg-muted">{toReadyText}</p>
          {lastMock !== undefined ? (
            <p className="text-[13px] text-fg-muted" data-testid="readiness-last-mock">
              {t('dash.hero.lastMock', {
                score: formatNumber(lastMock.correct),
                total: formatNumber(lastMock.total),
              })}{' '}
              <span className={lastMock.passed ? 'text-correct' : 'text-wrong'}>
                · {t(lastMock.passed ? 'mock.passed' : 'mock.failed')}
              </span>
            </p>
          ) : null}
        </div>
      </div>

      <p className="sr-only">
        {t('a11y.chartDescription', { description: `${chanceText} ${chanceLabel}. ${expectedText}.` })}
      </p>
      <p
        className="sr-only"
        role="progressbar"
        aria-label={chanceLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(shown * 100)}
        aria-valuetext={`${chanceText} ${chanceLabel}`}
      />
    </section>
  );
}
