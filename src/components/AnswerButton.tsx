import type { ReactNode } from 'react';
import { TranslationBlock } from '@/components/ui/TranslationBlock';
import { useT } from '@/i18n/useT';
import type { OptionKey, TranslationLocale } from '@/types';

/**
 * How an answer currently reads to the user.
 *
 * - `idle`        — not yet answered, tappable.
 * - `selected`    — what the user chose, before grading is shown (mock exam).
 * - `correct`     — after answering: this is the right option.
 * - `wrong`       — after answering: this is what the user picked, and it is wrong.
 * - `eliminated`  — struck out by hint step 2/3; still in the DOM (screen readers
 *                   must be able to hear that it was removed) but not tappable.
 * - `muted`       — after answering: a neither-chosen-nor-correct option.
 */
export type AnswerVisual = 'idle' | 'selected' | 'correct' | 'wrong' | 'eliminated' | 'muted';

export interface AnswerButtonProps {
  readonly optionKey: OptionKey;
  /** The German option text, or the bare panel number for picture questions. */
  readonly text: string;
  /** Translated option text, or `null` when translations are off / it is a panel number. */
  readonly translated: string | null;
  readonly translationLocale: TranslationLocale | null;
  readonly visual: AnswerVisual;
  readonly disabled: boolean;
  readonly onSelect: (key: OptionKey) => void;
}

// Rows of one grouped list (QuestionCard draws the container and dividers), so
// a row carries only its fill; green and red only ever mean right and wrong.
const VISUAL_CLASSES: Record<AnswerVisual, string> = {
  idle: 'bg-surface-raised text-fg active:bg-surface',
  selected: 'bg-accent-soft text-fg',
  correct: 'bg-correct/10 text-fg',
  wrong: 'bg-wrong/10 text-fg',
  eliminated: 'bg-surface-raised text-fg-muted line-through opacity-60',
  muted: 'bg-surface-raised text-fg-muted',
};

const BADGE_CLASSES: Record<AnswerVisual, string> = {
  idle: 'border-line text-fg-muted',
  selected: 'border-accent bg-accent text-accent-fg',
  correct: 'border-correct bg-correct text-accent-fg',
  wrong: 'border-wrong bg-wrong text-accent-fg',
  eliminated: 'border-line text-fg-muted',
  muted: 'border-line text-fg-muted',
};

/**
 * One of the four answers: a row of the answer list, full-width and at least 44px tall so it is a
 * comfortable thumb target at 375px, with the a/b/c/d badge on the leading side
 * (logical, so it moves to the right under `dir="rtl"`).
 *
 * The German text is always rendered. A translation, when active, is rendered
 * *underneath* inside its own `TranslationBlock` so an Arabic translation flips
 * only itself and not the button — let alone the page.
 */
export function AnswerButton({
  optionKey,
  text,
  translated,
  translationLocale,
  visual,
  disabled,
  onSelect,
}: AnswerButtonProps): ReactNode {
  const { t } = useT();
  const letter = optionKey.toUpperCase();
  // Every option keeps its translation, dimmed ones too: after answering, the
  // wrong options' meanings are part of what there is to learn.
  const sub =
    translated !== null && translationLocale !== null ? { text: translated, locale: translationLocale } : null;
  const showTranslation = sub !== null;
  const label = t('q.optionLabel', { letter });

  const statusLabel =
    visual === 'correct'
      ? t('a11y.correctAnswer')
      : visual === 'wrong'
        ? t('a11y.wrongAnswer')
        : visual === 'selected'
          ? t('a11y.selected')
          : null;

  const classes = [
    'flex w-full min-h-touch items-start gap-3 px-4 py-3 text-start',
    'text-base leading-snug transition-colors disabled:pointer-events-none',
    VISUAL_CLASSES[visual],
  ].join(' ');

  return (
    <button
      type="button"
      className={classes}
      disabled={disabled}
      onClick={() => onSelect(optionKey)}
      data-option={optionKey}
      data-visual={visual}
    >
      <span
        aria-hidden="true"
        className={[
          'mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-[1.5px] text-xs font-semibold',
          BADGE_CLASSES[visual],
        ].join(' ')}
      >
        {visual === 'correct' ? (
          <Mark path="M5 12.5l4.5 4.5L19 7.5" />
        ) : visual === 'wrong' ? (
          <Mark path="M6.5 6.5l11 11M17.5 6.5l-11 11" />
        ) : (
          letter
        )}
      </span>
      <span className="sr-only">{label}</span>
      <span className="min-w-0 flex-1">
        {/* German, so it keeps its own language and direction inside an RTL interface. */}
        <span lang="de" dir="ltr" className="block text-start" data-testid="answer-text">
          {text}
        </span>
        {/* The translation, then "your answer" as a small tag on a line of its own.
            Sharing the translation's line, a long translation pushed "· your answer"
            onto the next line starting with the dot. */}
        {showTranslation || visual === 'wrong' ? (
          <span className="mt-0.5 block text-sm text-fg-muted" data-testid="answer-sub">
            {sub !== null ? <TranslationBlock locale={sub.locale}>{sub.text}</TranslationBlock> : null}
            {visual === 'wrong' ? (
              <span
                aria-hidden="true"
                data-testid="your-answer"
                className={[
                  'inline-block whitespace-nowrap text-[13px] font-medium text-wrong',
                  showTranslation ? 'mt-0.5' : '',
                ].join(' ')}
              >
                {t('q.yourAnswer')}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      {statusLabel !== null ? <span className="sr-only">{statusLabel}</span> : null}
    </button>
  );
}

function Mark({ path }: { readonly path: string }): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}
