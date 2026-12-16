// The dashboard's hero: the predicted score out of 33 as a ring, one status pill
// saying whether that would pass, and how far there is still to go.
//
// FORM. A single ratio against a limit is a meter. The ring is decorative
// (aria-hidden); the same facts are a progressbar and a sentence for assistive
// tech, and the number and pill carry them visibly.
//
// HONESTY. "Would pass" only in the ready bands, i.e. comfortably above the pass
// mark; between 17 and the ready score it says "Borderline". The score is one
// decimal, never rounded to whole points: 16.6 shown as "17" would contradict
// the pill. The band is never colour-alone: a glyph and a word ride with it.
//
// The caller owns the empty state: with nothing answered the engine still
// returns 8.25/33 (a blind guess), and that must never be shown as a prediction.

import { useT } from '@/i18n/useT';
import type { Readiness, ReadinessBand } from '@/lib/readiness';
import type { MockResult } from '@/types';

const READY_BANDS: readonly ReadinessBand[] = ['ready', 'solid'];

/** Pill tint and glyph colour per band. Text stays AA on its tint. */
const PILL: Readonly<Record<ReadinessBand, { readonly pill: string; readonly glyph: string }>> = {
  notReady: { pill: 'bg-wrong/10 text-fg', glyph: 'text-wrong' },
  borderline: { pill: 'bg-caution/10 text-fg', glyph: 'text-caution' },
  ready: { pill: 'bg-correct/10 text-correct', glyph: 'text-correct' },
  solid: { pill: 'bg-correct/10 text-correct', glyph: 'text-correct' },
};

const RING = 84;
const STROKE = 9;
const R = (RING - STROKE) / 2;
const C = 2 * Math.PI * R;

function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function BandGlyph({ ready, className }: { readonly ready: boolean; readonly className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ready ? (
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      ) : (
        <>
          <path d="M12 6v7" />
          <path d="M12 17.5h.01" />
        </>
      )}
    </svg>
  );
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
  const { score, outOf, passMark, band } = readiness;
  const ready = READY_BANDS.includes(band);
  const style = PILL[band];

  const fraction = clampFraction(score / outOf);
  const scoreText = formatNumber(score, { maximumFractionDigits: 1 });
  const outOfText = t('dash.readiness.outOf', { score: scoreText, total: formatNumber(outOf) });
  const statusText = ready ? t('dash.hero.wouldPass') : t(`dash.readiness.band.${band}`);
  const neededText = t('dash.hero.needed', { mark: formatNumber(passMark) });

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
              className="stroke-accent"
              data-testid="readiness-arc"
            />
          ) : null}
        </svg>

        <div className="min-w-0">
          {/* The full "19.4 of 33" sentence is the progressbar's text; visually, a hero figure. */}
          <p className="flex items-baseline gap-1.5" aria-hidden="true">
            <span className="text-[34px] font-bold leading-none tabular-nums text-fg">{scoreText}</span>
            <span className="text-lg font-medium text-fg-muted">
              {t('dash.hero.ofTotal', { total: formatNumber(outOf) })}
            </span>
          </p>
          <p
            data-testid="readiness-pill"
            data-band={band}
            className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] font-medium ${style.pill}`}
          >
            <BandGlyph ready={ready} className={`h-3.5 w-3.5 shrink-0 ${style.glyph}`} />
            {/* The page title already names the band; the pill says what passing takes. */}
            <span>{neededText}</span>
          </p>
          <p className="mt-1 text-[13px] text-fg-muted">{toReadyText}</p>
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
        {t('a11y.chartDescription', { description: `${outOfText}. ${statusText}. ${neededText}.` })}
      </p>
      <p
        className="sr-only"
        role="progressbar"
        aria-label={t('a11y.progressBar', { percent: Math.round(fraction * 100) })}
        aria-valuemin={0}
        aria-valuemax={outOf}
        aria-valuenow={score}
        aria-valuetext={outOfText}
      />
    </section>
  );
}
