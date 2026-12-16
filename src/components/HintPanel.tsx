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
 * Each step costs more than the last: any hint resets the question's clean
 * streak, so it takes two later answers without hints (a day apart) to be
 * mastered, and an answer picked after step 3 has shown it counts as wrong (see
 * `recordAnswer`). That is why `hint.noMastery` is shown *before* the first
 * hint is taken and not as an apology afterwards — the user has to be able to
 * decline the trade.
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
  const { t, formatList } = useT();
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

  const eliminated = eliminatedOptions(question.id, question.solution, 2).map((key) => key.toUpperCase());

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={t('hint.button')}
      className="space-y-2 rounded-[10px] bg-accent-soft px-3 py-2.5 text-sm leading-snug text-fg focus:outline-none"
    >
      {/* The warning has to precede the first hint: after the tap the damage is done. */}
      {hintsUsed === 0 ? (
        <>
          <p className="text-fg-muted">{t('hint.noMastery')}</p>
          <div>{next}</div>
        </>
      ) : null}

      {/*
        aria-live, and present before it fills, so each step is announced without moving focus.
        Every step is the same shape: a "Hint n of 3" label on its own line, then the body, as
        separate blocks so copied text and a screen reader both get label, break, body. No glyph
        on any row: the label already names the step, and one icon per row would only repeat it.
      */}
      <ol aria-live="polite" className="space-y-2">
        {hintsUsed >= 1 ? (
          <HintStep step={1} label={t('hint.counter', { current: 1, total: MAX_HINTS })}>
            {/* The question's own hint; the topic name only for a question without one. */}
            {question.hint !== undefined ? (
              <p lang="de" dir="ltr" className="text-start" data-testid="hint-text">
                {question.hint}
              </p>
            ) : (
              <p>{t('hint.1.category', { category: t(`category.${question.category}`) })}</p>
            )}
            {question.hint !== undefined && translatedHint !== null && translationLocale !== null ? (
              <TranslationBlock locale={translationLocale} className="mt-0.5 text-fg-muted">
                {translatedHint}
              </TranslationBlock>
            ) : null}
          </HintStep>
        ) : null}

        {hintsUsed >= 2 ? (
          <HintStep step={2} label={t('hint.counter', { current: 2, total: MAX_HINTS })}>
            {/* The two struck at step 2, even once step 3 strikes the last one too. */}
            <p data-testid="hint-eliminated" data-letters={eliminated.join(' ')}>
              {t('hint.2.removed', { options: formatList(eliminated) })}
            </p>
          </HintStep>
        ) : null}

        {hintsUsed >= MAX_HINTS ? (
          <HintStep step={3} label={t('hint.counter', { current: 3, total: MAX_HINTS })}>
            <p>{t('fb.wrong.correctIs', { letter: question.solution.toUpperCase() })}</p>
          </HintStep>
        ) : null}
      </ol>

      {hintsUsed > 0 && !exhausted ? <div>{next}</div> : null}

      {lifetimeHints > 0 ? <p className="text-xs text-fg-muted">{t('hint.used', { count: lifetimeHints })}</p> : null}
    </section>
  );
}

/** One rung of the ladder: the label as its own line, the body beneath it. */
function HintStep({ step, label, children }: { step: number; label: string; children: ReactNode }): ReactNode {
  return (
    <li data-testid={`hint-step-${step}`}>
      <p data-testid="hint-label" className="text-xs font-semibold text-accent">
        {label}
      </p>
      {children}
    </li>
  );
}
