// The dashboard's top card: the predicted score out of 33, the two facts that
// qualify it, and the one thing to do next.
//
// FORM. A single ratio against a limit is a *meter*, not a chart — a hero figure
// plus one horizontal track, built from plain HTML so it mirrors under
// `dir="rtl"` on its own (the fill grows from the inline-start edge, the pass
// caption is positioned with `flex-basis`, which follows writing direction).
//
// The pass mark is a *reference line*, not a colour change: "17 to pass" is the
// fact that decides whether the user books the exam. Band colour is the second
// channel, never the only one — the band name is spelled out with a glyph,
// because the status hues sit close together under simulated CVD.
//
// TWO SCORES. The prediction (mastery across all 310 questions) and the last
// mock (one random draw of 33) disagree routinely, and a user who sees "19,
// Borderline" above "25, Passed" with no explanation stops trusting both. So
// they sit side by side here with one sentence saying what each measures.
//
// The caller owns the empty state: with nothing answered the engine still
// returns 8.25/33 (a blind guess), and that must never be shown as a prediction.

import type { ReactNode } from 'react';
import { useT } from '@/i18n/useT';
import type { Readiness, ReadinessBand } from '@/lib/readiness';
import type { MockResult } from '@/types';

interface BandStyle {
  readonly fill: string;
  readonly track: string;
  /** Glyph colour. Text never wears the data colour — only the glyph does. */
  readonly glyph: string;
}

const BAND_STYLES: Readonly<Record<ReadinessBand, BandStyle>> = {
  notReady: { fill: 'bg-wrong', track: 'bg-wrong/15', glyph: 'text-wrong' },
  borderline: { fill: 'bg-learning', track: 'bg-learning/15', glyph: 'text-learning' },
  ready: { fill: 'bg-accent', track: 'bg-accent/15', glyph: 'text-accent' },
  solid: { fill: 'bg-mastered', track: 'bg-mastered/15', glyph: 'text-mastered' },
};

const READY_BANDS: readonly ReadinessBand[] = ['ready', 'solid'];

function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Status is never colour-alone: every band ships with this glyph plus its name. */
function BandGlyph({ band, className }: { readonly band: ReadinessBand; readonly className: string }) {
  const isReady = READY_BANDS.includes(band);
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="10" cy="10" r="8" />
      {isReady ? (
        <path d="M6.2 10.4 8.8 13l5-5.6" />
      ) : (
        <>
          <path d="M10 6v4.5" />
          <path d="M10 13.8h.01" />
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
  /** Size of the active deck (310), for the "what the prediction covers" line. */
  readonly deckSize: number;
  /** The primary next action, rendered full-width at the bottom of the card. */
  readonly action: ReactNode;
}

export function ReadinessCard({ readiness, sessionsToReady, lastMock, deckSize, action }: ReadinessCardProps) {
  const { t, formatNumber } = useT();
  const { score, outOf, passMark, band } = readiness;
  const style = BAND_STYLES[band];

  const scoreFraction = clampFraction(score / outOf);
  const passFraction = clampFraction(passMark / outOf);
  // One decimal, never rounded to whole points: 16.6 shown as "17" would sit
  // next to "Not ready yet" and contradict the band.
  const scoreText = formatNumber(score, { maximumFractionDigits: 1 });
  const outOfText = t('dash.readiness.outOf', { score: scoreText, total: formatNumber(outOf) });
  const bandLabel = t(`dash.readiness.band.${band}`);
  const passLabel = t('dash.readiness.passMark', { mark: passMark });

  const toReadyText =
    sessionsToReady !== null
      ? t('dash.timeToReady.value', { count: sessionsToReady })
      : READY_BANDS.includes(band)
        ? t('dash.timeToReady.ready')
        : t('dash.timeToReady.unknown');

  return (
    <section aria-labelledby="dash-readiness" className="rounded-2xl border border-line bg-surface-raised p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="dash-readiness" className="text-xs font-medium text-fg-muted">
            {t('dash.readiness.predicted')}
          </h2>
          {/* Hero figure plus a short suffix; the full "19 of 33" sentence is in
              the text alternative, so the visual can stay compact in every locale. */}
          <p className="mt-1 flex items-baseline gap-1.5" aria-hidden="true">
            <span className="text-5xl font-semibold leading-none text-fg">{scoreText}</span>
            <span className="text-lg font-medium text-fg-muted">{t('dash.readiness.outOfSuffix', { total: formatNumber(outOf) })}</span>
          </p>
        </div>
        <p className={`mt-1 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium text-fg ${style.track}`}>
          <BandGlyph band={band} className={`h-4 w-4 shrink-0 ${style.glyph}`} />
          <span>{bandLabel}</span>
        </p>
      </div>

      <div className="relative mt-4" aria-hidden="true">
        <div className={`relative h-2.5 w-full overflow-hidden rounded-[4px] ${style.track}`}>
          <div
            className={`absolute inset-y-0 start-0 rounded-e-[4px] ${style.fill}`}
            style={{ inlineSize: `${scoreFraction * 100}%` }}
          />
        </div>
        <div
          className="absolute -inset-y-1 w-0.5 rounded-full bg-fg"
          style={{ insetInlineStart: `${passFraction * 100}%` }}
        />
      </div>
      <div className="mt-1.5 flex text-xs">
        <div aria-hidden="true" className="shrink-0" style={{ flexBasis: `${passFraction * 100}%` }} />
        <span className="min-w-0 ps-1 font-medium text-fg">{passLabel}</span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line text-sm">
        <div className="bg-surface-raised p-2.5">
          <dt className="text-xs text-fg-muted">{t('dash.readiness.toReady')}</dt>
          <dd className="mt-0.5 font-semibold text-fg">{toReadyText}</dd>
        </div>
        <div className="bg-surface-raised p-2.5">
          <dt className="text-xs text-fg-muted">{t('dash.readiness.lastMock')}</dt>
          <dd className="mt-0.5 font-semibold text-fg">
            {lastMock === undefined ? (
              t('dash.readiness.noMock')
            ) : (
              <>
                <span className="tabular-nums">
                  {t('dash.readiness.outOf', { score: formatNumber(lastMock.correct), total: formatNumber(lastMock.total) })}
                </span>{' '}
                <span className={`text-xs font-medium ${lastMock.passed ? 'text-accent' : 'text-wrong'}`}>
                  {t(lastMock.passed ? 'mock.passed' : 'mock.failed')}
                </span>
              </>
            )}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-fg-muted">{t('dash.readiness.compare', { total: formatNumber(deckSize) })}</p>

      <div className="mt-4">{action}</div>

      {/* Text alternative: what a sighted reader concludes from the meter. */}
      <p className="sr-only">
        {t('a11y.chartDescription', { description: `${outOfText}. ${passLabel}. ${bandLabel}.` })}
      </p>
      <p
        className="sr-only"
        role="progressbar"
        aria-label={t('a11y.progressBar', { percent: Math.round(scoreFraction * 100) })}
        aria-valuemin={0}
        aria-valuemax={outOf}
        aria-valuenow={score}
        aria-valuetext={outOfText}
      />
    </section>
  );
}

