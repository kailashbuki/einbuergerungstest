import { useState, type ReactNode } from 'react';
import { TranslationBlock } from '@/components/ui/TranslationBlock';
import { LOCALE_INFO } from '@/i18n/locales';
import { useT } from '@/i18n/useT';
import { seedFromQuestionId } from '@/store/session';
import type { Question, TranslationLocale } from '@/types';

/** How many `fb.correct.N` variants exist in the message tables. */
const PRAISE_VARIANTS = 5;

export interface FeedbackPanelProps {
  readonly question: Question;
  readonly correct: boolean;
  /** Streak so far in this session; `0` hides the badge. */
  readonly streak: number;
  /** Translated explanation, or `null`. */
  readonly translatedExplanation: string | null;
  readonly translationLocale: TranslationLocale | null;
  /** Whether the translation is open: the explanation then leads in that language. */
  readonly preferTranslation: boolean;
  /** `'done'` confirms a requeue; the requeue button itself sits next to Next. */
  readonly requeueState: 'unavailable' | 'offer' | 'done';
}

/**
 * Post-answer feedback.
 *
 * Wrapped in `aria-live="polite"`: the verdict appears without stealing focus,
 * which matters because focus stays on the answer the user just pressed and the
 * next control they want is the Next button below.
 *
 * Praise is varied so five correct answers in a row do not read like a machine,
 * but the variant is chosen from the question id rather than at random — a
 * re-render must not reshuffle the wording under the user's eyes.
 */
export function FeedbackPanel({
  question,
  correct,
  streak,
  translatedExplanation,
  translationLocale,
  preferTranslation,
  requeueState,
}: FeedbackPanelProps): ReactNode {
  const { t } = useT();
  const hasTranslation = translatedExplanation !== null && translationLocale !== null;
  // One language at a time: the reader's own while the translation is open, with
  // the German a tap away; German otherwise. Choosing per question keeps a
  // switch from carrying over to the next one.
  const [germanFor, setGermanFor] = useState<string | null>(null);
  const showGerman = !hasTranslation || !preferTranslation || germanFor === question.id;

  const praiseIndex = (seedFromQuestionId(question.id) % PRAISE_VARIANTS) + 1;
  const verdict = correct ? t(`fb.correct.${praiseIndex}`) : t('fb.wrong');
  const hasExplanation = question.explanation.trim().length > 0;

  return (
    <section
      aria-live="polite"
      className={[
        'rounded-xl border-s-4 bg-surface-raised p-3',
        correct ? 'border-correct' : 'border-wrong',
      ].join(' ')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-semibold text-fg">
          {verdict}
          {!correct ? (
            <span className="font-normal"> {t('fb.wrong.correctIs', { letter: question.solution.toUpperCase() })}</span>
          ) : null}
        </p>
        {correct && streak > 1 ? (
          <p className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
            {t('fb.streak', { count: streak })}
          </p>
        ) : null}
      </div>

      {hasExplanation ? (
        <div className="mt-2" data-testid="explanation">
          <p className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('fb.why')}</p>
          {!showGerman && translationLocale !== null ? (
            <TranslationBlock locale={translationLocale} className="mt-0.5 text-[15px] leading-relaxed text-fg">
              {translatedExplanation}
            </TranslationBlock>
          ) : (
            <p lang="de" className="mt-0.5 text-[15px] leading-relaxed text-fg">
              {question.explanation}
            </p>
          )}
          {hasTranslation && preferTranslation ? (
            <button
              type="button"
              onClick={() => setGermanFor(showGerman ? null : question.id)}
              className="mt-1 min-h-touch text-sm font-medium text-accent"
            >
              {showGerman && translationLocale !== null
                ? t('fb.readTranslation', { language: LOCALE_INFO[translationLocale].endonym })
                : t('fb.readGerman')}
            </button>
          ) : null}
        </div>
      ) : null}

      {requeueState === 'done' ? (
        <p className="mt-2 text-sm text-fg-muted">{t('fb.requeued')}</p>
      ) : null}
    </section>
  );
}
