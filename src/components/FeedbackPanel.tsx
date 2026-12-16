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
 * The spoken verdict: "Not quite. The correct answer is A." On screen the answer
 * rows already say right and wrong, so QuestionCard puts this in a live region
 * that exists before it fills, and only there.
 *
 * Praise is varied so five correct answers in a row do not read like a machine,
 * but the variant is chosen from the question id rather than at random — a
 * re-render must not reshuffle the wording.
 */
export function verdictText(
  t: (key: string, vars?: Record<string, string | number>) => string,
  question: Question,
  correct: boolean,
): string {
  if (correct) return t(`fb.correct.${(seedFromQuestionId(question.id) % PRAISE_VARIANTS) + 1}`);
  return `${t('fb.wrong')} ${t('fb.wrong.correctIs', { letter: question.solution.toUpperCase() })}`;
}

/**
 * Post-answer feedback: the "Why" card, the streak chip and the requeue
 * confirmation. The verdict itself is in {@link verdictText}.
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
  const hasTranslation =
    translatedExplanation !== null && translatedExplanation.trim().length > 0 && translationLocale !== null;
  // One language at a time: the reader's own while the translation is open, with
  // the German a tap away; German otherwise. Choosing per question keeps a
  // switch from carrying over to the next one.
  const [germanFor, setGermanFor] = useState<string | null>(null);
  const showGerman = !hasTranslation || !preferTranslation || germanFor === question.id;

  const hasExplanation = question.explanation.trim().length > 0;

  const streakChip =
    correct && streak > 1 ? (
      <p className="shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
        {t('fb.streak', { count: streak })}
      </p>
    ) : null;

  return (
    <section className="space-y-2" data-testid="feedback">
      {hasExplanation ? (
        <div className="rounded-xl bg-surface-raised px-4 py-3" data-testid="explanation">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-medium uppercase tracking-wide text-fg-muted">{t('fb.why')}</p>
            {streakChip}
          </div>
          {!showGerman && translationLocale !== null ? (
            <TranslationBlock locale={translationLocale} className="mt-0.5 text-[15px] leading-relaxed text-fg">
              {translatedExplanation}
            </TranslationBlock>
          ) : (
            <p lang="de" dir="ltr" className="mt-0.5 text-start text-[15px] leading-relaxed text-fg">
              {question.explanation}
            </p>
          )}
          {hasTranslation && preferTranslation ? (
            <button
              type="button"
              onClick={() => setGermanFor(showGerman ? null : question.id)}
              className="-my-1 min-h-touch text-[14.5px] font-medium text-accent"
            >
              {showGerman && translationLocale !== null
                ? t('fb.readTranslation', { language: LOCALE_INFO[translationLocale].endonym })
                : t('fb.readGerman')}
            </button>
          ) : null}
        </div>
      ) : streakChip !== null ? (
        <div className="flex">{streakChip}</div>
      ) : null}

      {requeueState === 'done' ? (
        <p className="px-1 text-sm text-fg-muted" data-testid="requeued">
          {t('fb.requeued')}
        </p>
      ) : null}
    </section>
  );
}
