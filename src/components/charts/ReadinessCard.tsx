// The dashboard's hero, in three tiers:
//   1. the heading: whether the user would pass, in words (see `outlookFor`);
//   2. the score behind that verdict, in whole questions, on a bar from 0 to
//      the exam's 33 with a tick at the pass mark, so "how far above or below
//      17" is a distance you can see; then how many questions have been seen
//      and, while not ready, how many sessions to go. Once ready the heading
//      already says so, and "You are ready now" would only repeat it;
//   3. the last mock, a separate row under a rule, linking to its review: it
//      is a past result, not part of the prediction, and may disagree with it.
//
// WHY NO PERCENTAGE. The pass chance rests on hand-set per-question
// probabilities nothing has calibrated against real exams; "99%" claims a
// precision the model does not have. It shows only as the heading's words.
//
// The caller owns the empty state: with nothing answered the engine still
// returns a blind-guess score, and that must never be shown as a prediction.

import { Link } from 'react-router-dom';
import { Chevron } from '@/components/practice';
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

export interface ReadinessCardProps {
  readonly readiness: Readiness;
  /** From `estimatedSessionsToReady`; `null` when already ready or not estimable. */
  readonly sessionsToReady: number | null;
  /** Most recent mock taken in the active Bundesland, if any. */
  readonly lastMock: MockResult | undefined;
  /** Questions answered at least once, of `deckSize`. */
  readonly seen: number;
  readonly deckSize: number;
}

export function ReadinessCard({ readiness, sessionsToReady, lastMock, seen, deckSize }: ReadinessCardProps) {
  const { t, formatNumber } = useT();
  const { score, outOf, passMark, passChance } = readiness;
  // The same "ready" as the heading and the sessions-to-ready line.
  const ready = isPredictedToPass(passChance);

  const whole = wholeScore(score, passMark);
  const share = (n: number): string => `${(100 * Math.min(1, Math.max(0, n / outOf))).toFixed(1)}%`;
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
      <p className="mt-1 text-[17px] font-semibold leading-snug tabular-nums text-fg" data-testid="readiness-expected">
        {rightText}
      </p>

      {/* 0 to 33, filled to the expected score, with a tick at the pass mark. The
          numbers are in the lines around it, so the bar itself is decorative. */}
      <div aria-hidden="true" className="mt-2.5" data-testid="readiness-bar">
        <div className="relative h-2.5 rounded-full bg-line">
          <div
            className={`h-full rounded-full ${ready ? 'bg-correct' : 'bg-accent'}`}
            style={{ width: share(whole) }}
            data-testid="readiness-fill"
          />
          <div
            className="absolute -top-1 h-[18px] w-0.5 -translate-x-1/2 rounded-full bg-fg rtl:translate-x-1/2"
            style={{ insetInlineStart: share(passMark) }}
            data-testid="readiness-tick"
          />
        </div>
        <div className="relative mt-1 h-4 text-[12px] leading-4 tabular-nums text-fg-muted">
          <span className="absolute start-0">{formatNumber(0)}</span>
          <span
            className="absolute -translate-x-1/2 whitespace-nowrap font-medium text-fg rtl:translate-x-1/2"
            style={{ insetInlineStart: share(passMark) }}
          >
            {neededText}
          </span>
          <span className="absolute end-0">{formatNumber(outOf)}</span>
        </div>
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

      {lastMock !== undefined ? (
        <Link
          to={`/review/${lastMock.id}`}
          className="-mx-4 -mb-4 mt-3 flex min-h-touch items-center gap-2 border-t border-line px-4 py-2.5 text-[15px]"
          data-testid="readiness-last-mock"
        >
          <span className="min-w-0 flex-1 tabular-nums text-fg">
            {t('dash.hero.lastMock', {
              score: formatNumber(lastMock.correct),
              total: formatNumber(lastMock.total),
            })}
          </span>
          <span className={`font-medium ${lastMock.passed ? 'text-correct' : 'text-wrong'}`}>
            {t(lastMock.passed ? 'mock.passed' : 'mock.failed')}
          </span>
          <Chevron />
        </Link>
      ) : null}

      <p className="sr-only">{t('a11y.chartDescription', { description: `${outlookText}. ${expectedText}.` })}</p>
    </section>
  );
}
