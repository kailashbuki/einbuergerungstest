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
 * `recordAnswer`). The Hint button gives the first hint straight away, so the
 * panel only exists once one is taken; `hint.noMastery` says the cost under
 * the hints (and as the Hint button's tooltip, for a pointer), so the learner
 * knows before taking the next one.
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
      className="mt-1 inline-flex min-h-touch items-center rounded-lg bg-accent px-3.5 text-sm font-semibold text-accent-fg disabled:opacity-50"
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
      {/*
        aria-live, and present before it fills, so each step is announced without moving focus.
        Every step is the same shape: "Hint n of 3:" in bold, then the hint on the same line. No
        glyph on any row: the label already names the step, and one icon per row would only repeat it.
      */}
      <ol aria-live="polite" className="space-y-2">
        {hintsUsed >= 1 ? (
          <HintStep
            step={1}
            label={t('hint.counter.inline', { current: 1, total: MAX_HINTS })}
            after={
              question.hint !== undefined && translatedHint !== null && translationLocale !== null ? (
                <TranslationBlock locale={translationLocale} className="mt-0.5 text-fg-muted">
                  {translatedHint}
                </TranslationBlock>
              ) : null
            }
          >
            {/* The question's own hint; the topic name only for a question without one. */}
            {question.hint !== undefined ? (
              <bdi lang="de" dir="ltr" className="text-start" data-testid="hint-text">
                {question.hint}
              </bdi>
            ) : (
              <span>{t('hint.1.category', { category: t(`category.${question.category}`) })}</span>
            )}
          </HintStep>
        ) : null}

        {hintsUsed >= 2 ? (
          <HintStep step={2} label={t('hint.counter.inline', { current: 2, total: MAX_HINTS })}>
            {/* The two struck at step 2, even once step 3 strikes the last one too. */}
            <span data-testid="hint-eliminated" data-letters={eliminated.join(' ')}>
              {t('hint.2.removed', { options: formatList(eliminated) })}
            </span>
          </HintStep>
        ) : null}

        {hintsUsed >= MAX_HINTS ? (
          <HintStep step={3} label={t('hint.counter.inline', { current: 3, total: MAX_HINTS })}>
            <span>{t('fb.wrong.correctIs', { letter: question.solution.toUpperCase() })}</span>
          </HintStep>
        ) : null}
      </ol>

      {/* What hints cost, under the hints: a touch screen has no tooltip. */}
      <p className="text-xs text-fg-muted" data-testid="hint-cost">
        {t('hint.noMastery')}
      </p>

      {!exhausted ? <div>{next}</div> : null}

      {lifetimeHints > 0 ? <p className="text-xs text-fg-muted">{t('hint.used', { count: lifetimeHints })}</p> : null}
    </section>
  );
}

/** One rung of the ladder: "Hint n of 3:" in bold, then the body on the same line. */
function HintStep({
  step,
  label,
  after = null,
  children,
}: {
  step: number;
  label: string;
  /** A block under the line, e.g. the hint's translation. */
  after?: ReactNode;
  children: ReactNode;
}): ReactNode {
  return (
    <li data-testid={`hint-step-${step}`}>
      <p className="text-start">
        <span data-testid="hint-label" className="font-semibold text-accent">
          {label}
        </span>{' '}
        {children}
      </p>
      {after}
    </li>
  );
}
