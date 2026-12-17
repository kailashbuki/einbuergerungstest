// The dashboard's hero. Its heading says in words whether the user would pass
// (see `outlookFor`); under it, the score behind that verdict in whole
// questions, how far there is to go, and the last mock.
//
// WHY NO PERCENTAGE. The pass chance rests on hand-set per-question
// probabilities nothing has calibrated against real exams; "99%" claims a
// precision the model does not have. The ring still fills with that chance,
// as a shape, not a figure.
//
// The caller owns the empty state: with nothing answered the engine still
// returns a blind-guess score, and that must never be shown as a prediction.

import { useT } from '@/i18n/useT';
import { isPredictedToPass, outlookFor, type Readiness } from '@/lib/readiness';
import type { MockResult } from '@/types';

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
  const { t, formatNumber } = useT();
  const { score, outOf, passMark, passChance } = readiness;
  // The same "ready" as the heading and the sessions-to-ready line.
  const ready = isPredictedToPass(passChance);

  const fraction = clampFraction(passChance);
  const outlook = outlookFor(passChance);
  const outlookText = t(`dash.outlook.${outlook}`);
  const rightText = t('dash.hero.right', {
    score: formatNumber(wholeScore(score, passMark)),
    total: formatNumber(outOf),
  });
  const neededText = t('dash.hero.needed', { mark: formatNumber(passMark) });
  const expectedText = `${rightText} · ${neededText}`;

  const toReadyText =
    sessionsToReady !== null
      ? t('dash.hero.sessions', { count: sessionsToReady })
      : ready
        ? t('dash.timeToReady.ready')
        : t('dash.timeToReady.unknown');

  return (
    <section aria-labelledby="dash-readiness" className="rounded-xl bg-surface-raised p-4">
      {/* "Would I pass?", answered in words; the ring and lines below give the score behind it. */}
      <h2 id="dash-readiness" data-outlook={outlook} className="text-[22px] font-bold leading-snug text-fg">
        {outlookText}
      </h2>
      <div className="mt-3 flex items-center gap-4">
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
          <p className="text-[17px] font-semibold leading-snug tabular-nums text-fg" data-testid="readiness-expected">
            {rightText}
          </p>
          <p className="text-[15px] text-fg">{neededText}</p>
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

      <p className="sr-only">{t('a11y.chartDescription', { description: `${outlookText}. ${expectedText}.` })}</p>
    </section>
  );
}
