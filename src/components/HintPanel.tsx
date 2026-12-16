import { useEffect, useRef, type ReactNode } from 'react';
import { TranslationBlock } from '@/components/ui/TranslationBlock';
import { useT } from '@/i18n/useT';
import { MAX_HINTS, eliminatedOptions } from '@/store/session';
import type { Question, TranslationLocale } from '@/types';

export interface HintPanelProps {
  readonly question: Question;
  /** Hints already taken for this attempt, 0–{@link MAX_HINTS}. */
  readonly hintsUsed: number;
  /** Total hints this question has ever cost, from persisted progress. */
  readonly lifetimeHints: number;
  readonly disabled: boolean;
  readonly onHint: () => void;
  /**
   * The hint in the learner's translation language, or `null`. Passed only
   * while the question's translation is open, so the hint follows the same
   * "Show translation" switch as the question and its answers.
   */
  readonly translatedHint?: string | null;
  readonly translationLocale?: TranslationLocale | null;
}

/**
 * The three-step hint ladder.
 *
 * Each step costs more than the last and the cost is permanent: the app store
 * accumulates `hintsUsed` for the question's whole lifetime and `masteryOf`
 * refuses ★★★ to any question with a non-zero count. That is why
 * `hint.noMastery` is shown *before* the first hint is taken and not as an
 * apology afterwards — the user has to be able to decline an irreversible trade.
 *
 * Step 2's elimination is derived from the question id (see `eliminatedOptions`),
 * so the same two options disappear every time. Re-rolling for a kinder hint is
 * not a strategy the app offers.
 */
export function HintPanel({
  question,
  hintsUsed,
  lifetimeHints,
  disabled,
  onHint,
  translatedHint = null,
  translationLocale = null,
}: HintPanelProps): ReactNode {
  const { t } = useT();
  const exhausted = hintsUsed >= MAX_HINTS;
  const sectionRef = useRef<HTMLElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (exhausted && refocus.current) sectionRef.current?.focus();
    refocus.current = false;
  }, [exhausted]);

  const next = (
    <button
      type="button"
      onClick={() => {
        // The last hint removes this button; keep focus in the panel, not on the page.
        if (hintsUsed + 1 >= MAX_HINTS) refocus.current = true;
        onHint();
      }}
      disabled={disabled}
      className="mt-1 inline-flex min-h-[40px] items-center rounded-lg bg-accent px-3.5 text-sm font-semibold text-accent-fg disabled:opacity-50"
    >
      {t('hint.reveal', { current: hintsUsed + 1, total: MAX_HINTS })}
    </button>
  );

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={t('hint.button')}
      className="flex items-start gap-2 rounded-[10px] bg-accent-soft px-3 py-2.5 text-sm leading-snug text-fg focus:outline-none"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
        className="mt-px h-4 w-4 shrink-0 text-accent"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" />
      </svg>

      <div className="min-w-0 flex-1 space-y-1.5">
        {/* The warning has to precede the first hint: after the tap the damage is done. */}
        {hintsUsed === 0 ? (
          <>
            <p className="text-fg-muted">{t('hint.noMastery')}</p>
            <div>{next}</div>
          </>
        ) : null}

        {/* aria-live, and present before it fills, so each step is announced without moving focus. */}
        <div aria-live="polite" className="space-y-1.5">
          {hintsUsed >= 1 ? (
            <div data-testid="hint-step-1">
              <p>
                <b className="me-1 font-semibold text-accent">{t('hint.button')}</b>
                {/* The question's own hint; the topic name only for a question without one. */}
                {question.hint !== undefined ? (
                  <span lang="de" data-testid="hint-text">
                    {question.hint}
                  </span>
                ) : (
                  <span>{t('hint.1.category', { category: t(`category.${question.category}`) })}</span>
                )}
              </p>
              {question.hint !== undefined && translatedHint !== null && translationLocale !== null ? (
                <TranslationBlock locale={translationLocale} className="mt-0.5 text-fg-muted">
                  {translatedHint}
                </TranslationBlock>
              ) : null}
            </div>
          ) : null}

          {hintsUsed >= 2 ? (
            <p>
              <b className="me-1 font-semibold text-accent">{t('hint.counter', { current: 2, total: MAX_HINTS })}</b>
              {t('hint.2.done')}{' '}
              <span data-testid="hint-eliminated">
                {/* The two struck at step 2, even once step 3 strikes the last one too. */}
                {eliminatedOptions(question.id, question.solution, 2)
                  .map((key) => key.toUpperCase())
                  .join(', ')}
              </span>
            </p>
          ) : null}

          {hintsUsed >= MAX_HINTS ? (
            <p>
              <b className="me-1 font-semibold text-accent">{t('hint.counter', { current: 3, total: MAX_HINTS })}</b>
              {t('fb.wrong.correctIs', { letter: question.solution.toUpperCase() })}
            </p>
          ) : null}
        </div>

        {hintsUsed > 0 && !exhausted ? <p>{next}</p> : null}

        {lifetimeHints > 0 ? <p className="text-xs text-fg-muted">{t('hint.used', { count: lifetimeHints })}</p> : null}
      </div>
    </section>
  );
}
