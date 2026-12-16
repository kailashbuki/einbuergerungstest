import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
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
  const struck = eliminatedOptions(question.id, question.solution, hintsUsed);
  const sectionRef = useRef<HTMLElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (exhausted && refocus.current) sectionRef.current?.focus();
    refocus.current = false;
  }, [exhausted]);

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={t('hint.button')}
      className="rounded-xl bg-accent-soft p-3 focus:outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-accent">
          {hintsUsed > 0 ? t('hint.counter', { current: hintsUsed, total: MAX_HINTS }) : t('hint.button')}
        </p>
        {!exhausted ? (
          <Button
            variant="secondary"
            onClick={() => {
              // The last hint removes this button; keep focus in the panel, not on the page.
              if (hintsUsed + 1 >= MAX_HINTS) refocus.current = true;
              onHint();
            }}
            disabled={disabled}
            className="min-h-0 px-3 py-1.5 text-sm"
          >
            {t('hint.reveal', { current: hintsUsed + 1, total: MAX_HINTS })}
          </Button>
        ) : null}
      </div>

      {/* The warning has to precede the first hint: after the tap the damage is done. */}
      {hintsUsed === 0 ? <p className="mt-1 text-sm text-fg-muted">{t('hint.noMastery')}</p> : null}

      {/* aria-live so each newly revealed step is announced without moving focus. */}
      <div aria-live="polite" className="space-y-2 [&:not(:empty)]:mt-1">
        {hintsUsed >= 1 ? (
          <div>
            <p className="text-sm font-semibold text-fg">{t('hint.1.title')}</p>
            {/* The question's own hint; the topic name only for a question without one. */}
            {question.hint !== undefined ? (
              <>
                <p lang="de" data-testid="hint-text" className="text-sm text-fg">
                  {question.hint}
                </p>
                {translatedHint !== null && translationLocale !== null ? (
                  <TranslationBlock locale={translationLocale} className="mt-1 text-sm text-fg-muted">
                    {translatedHint}
                  </TranslationBlock>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-fg-muted">
                {t('hint.1.category', { category: t(`category.${question.category}`) })}
              </p>
            )}
          </div>
        ) : null}

        {hintsUsed >= 2 ? (
          <div>
            <p className="text-sm font-semibold text-fg">{t('hint.2.title')}</p>
            <p className="text-sm text-fg-muted">
              {t('hint.2.done')}{' '}
              <span data-testid="hint-eliminated">{struck.map((key) => key.toUpperCase()).join(', ')}</span>
            </p>
          </div>
        ) : null}

        {hintsUsed >= MAX_HINTS ? (
          <div>
            <p className="text-sm font-semibold text-fg">{t('hint.3.title')}</p>
            <p className="text-sm text-fg-muted">
              {t('fb.wrong.correctIs', { letter: question.solution.toUpperCase() })}
            </p>
          </div>
        ) : null}
      </div>

      {lifetimeHints > 0 ? (
        <p className="mt-2 text-xs text-fg-muted">{t('hint.used', { count: lifetimeHints })}</p>
      ) : null}
    </section>
  );
}
