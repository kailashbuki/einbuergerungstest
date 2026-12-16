import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { AnswerButton, type AnswerVisual } from '@/components/AnswerButton';
import { FeedbackPanel, verdictText } from '@/components/FeedbackPanel';
import { FlagButton } from '@/components/FlagButton';
import { HintPanel } from '@/components/HintPanel';
import { NoteEditor, NoteGlyph } from '@/components/NoteEditor';
import { Button } from '@/components/ui/Button';
import { TranslationBlock } from '@/components/ui/TranslationBlock';
import { asset } from '@/config/paths';
import { activeTranslationLocale } from '@/i18n/dir';
import { loadQuestionTranslations } from '@/i18n/index';
import { LOCALE_INFO } from '@/i18n/locales';
import { useT } from '@/i18n/useT';
import { cancelSpeech, isTtsAvailable, speakGerman } from '@/lib/tts';
import { useQuestionProgress, useSettings } from '@/store';
import { MAX_HINTS, eliminatedOptions } from '@/store/session';
import {
  OPTION_KEYS,
  type OptionKey,
  type Question,
  type QuestionTranslation,
  type QuestionTranslations,
  type TranslationLocale,
} from '@/types';

/* ───────────────────────────── translations ─────────────────────────────── */

/**
 * Synchronous mirror of `loadQuestionTranslations`'s own cache. The async loader
 * is memoised, but it still resolves on a microtask, which would flash an
 * untranslated question on every single card. Remembering the resolved table
 * here lets the *next* question render translated on its first paint.
 */
const TRANSLATION_SNAPSHOT = new Map<TranslationLocale, QuestionTranslations>();

export interface ActiveTranslations {
  readonly locale: TranslationLocale | null;
  readonly translations: QuestionTranslations | null;
}

/**
 * The active question-translation table, lazily loaded.
 *
 * Reads `settings.translation` — which is completely independent of
 * `settings.uiLocale`. An English interface showing an Arabic translation is a
 * normal, supported combination, so nothing here may touch `<html dir>`; the
 * flip is done per block by `<TranslationBlock>`.
 */
export function useQuestionTranslations(): ActiveTranslations {
  const { translation } = useSettings();
  const locale = activeTranslationLocale(translation);
  const [translations, setTranslations] = useState<QuestionTranslations | null>(() =>
    locale === null ? null : (TRANSLATION_SNAPSHOT.get(locale) ?? null),
  );

  useEffect(() => {
    if (locale === null) {
      setTranslations(null);
      return undefined;
    }
    const cached = TRANSLATION_SNAPSHOT.get(locale);
    if (cached !== undefined) {
      setTranslations(cached);
      return undefined;
    }
    let cancelled = false;
    // One locale, once — never all seven.
    void loadQuestionTranslations(locale).then((loaded) => {
      if (loaded !== null) TRANSLATION_SNAPSHOT.set(locale, loaded);
      if (!cancelled) setTranslations(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  return { locale, translations };
}

/* ──────────────────────────── picture questions ─────────────────────────── */

const NUMERIC = /^\d+$/;

/**
 * True for the ~35 questions whose four options are bare panel numbers
 * ("1".."4") pointing at the numbered quadrants of one composite image. Their
 * options are not prose: they must not be translated (there is nothing to
 * translate) and they must read as the panel number they refer to.
 *
 * Numeric options *without* an image (`"Wie viele Bundesländer…"` → 3/4/5/6) are
 * genuine answers and are deliberately excluded.
 */
export function isPanelQuestion(question: Question): boolean {
  if (question.image === undefined) return false;
  return OPTION_KEYS.every((key) => NUMERIC.test(question.options[key].trim()));
}

/* ─────────────────────────────── the card ───────────────────────────────── */

export interface QuestionCardProps {
  readonly question: Question;
  /** Hints taken for this attempt. Ignored when `bare`. */
  readonly hintsUsed?: number;
  readonly onHint?: () => void;
  /** Controlled recall-first reveal. Omit both to let the card manage it itself. */
  readonly optionsRevealed?: boolean;
  readonly onReveal?: () => void;
  readonly chosen?: OptionKey | null;
  readonly answered?: boolean;
  readonly onAnswer?: (key: OptionKey) => void;
  /** Streak so far, for the `fb.streak` badge. */
  readonly streak?: number;
  readonly onNext?: () => void;
  readonly nextLabel?: string;
  readonly onSkip?: () => void;
  readonly requeueState?: 'unavailable' | 'offer' | 'done';
  readonly onRequeue?: () => void;
  /**
   * Mock-exam mode: no hints, no explanation, no flag, no note, no correctness
   * feedback. The exam gives none of those, so practising under them would
   * inflate the predicted score.
   */
  readonly bare?: boolean;
  /** The level or topic the question belongs to, after its number in the meta line. */
  readonly topic?: string | undefined;
  /** The session bar carries the flag; the card then leaves it out. */
  readonly flagInHeader?: boolean;
}

/**
 * The single reusable question unit: learn session, drill, and — with `bare` —
 * the mock exam.
 *
 * Layout is built around the thumb: the question text, image and hints occupy
 * the scrollable upper area, and the four answers are pinned to the bottom of
 * the card with `mt-auto` so they are always reachable one-handed at 375px and
 * never require a stretch to the top of the screen.
 *
 * Recall-first (`settings.recallFirst`) hides the options on first render. That
 * is the pedagogical core: recognising the right answer in a list is far easier
 * than recalling it, and only the second skill transfers to the exam. The
 * options are not merely visually hidden — they are absent from the DOM, so
 * neither a screen reader nor a curious tab press can leak them.
 */
/** True while `ref` sits at its sticky offset, i.e. the page has scrolled past it. */
function useIsStuck(ref: RefObject<HTMLElement | null>): boolean {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const check = () => {
      const top = parseFloat(getComputedStyle(el).top);
      // The element's own resting spot is below its offset; once scrolled up to
      // the offset it stops there, and its natural flow position (the parent's
      // top) has moved above it.
      const parentTop = el.parentElement?.getBoundingClientRect().top ?? 0;
      setStuck(Number.isFinite(top) && parentTop < top - 1);
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [ref]);
  return stuck;
}

export function QuestionCard({
  question,
  hintsUsed = 0,
  onHint,
  optionsRevealed,
  onReveal,
  chosen = null,
  answered = false,
  onAnswer,
  streak = 0,
  onNext,
  nextLabel,
  onSkip,
  requeueState = 'unavailable',
  onRequeue,
  bare = false,
  topic,
  flagInHeader = false,
}: QuestionCardProps): ReactNode {
  const { t } = useT();
  const settings = useSettings();
  const { locale, translations } = useQuestionTranslations();
  const progress = useQuestionProgress(question.id);

  /* ── recall-first reveal: controlled by the session, self-managed otherwise ── */
  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  const selfRevealed = !settings.recallFirst || revealedFor === question.id;
  const revealed = optionsRevealed ?? selfRevealed;
  const reveal = useCallback(() => {
    if (onReveal !== undefined) onReveal();
    else setRevealedFor(question.id);
  }, [onReveal, question.id]);
  const hide = useCallback(() => {
    // Only meaningful in the uncontrolled case; the session never un-reveals.
    setRevealedFor(null);
  }, []);

  /* ───────────────────────────── translation ─────────────────────────────── */
  const translation: QuestionTranslation | undefined = translations === null ? undefined : translations[question.id];
  const [translationOpenFor, setTranslationOpenFor] = useState<string | null>(null);
  const translationOpen = settings.alwaysShowTranslation || translationOpenFor === question.id;
  // Hint and note open per question, so the next question starts closed.
  const [hintOpenFor, setHintOpenFor] = useState<string | null>(null);
  const [noteOpenFor, setNoteOpenFor] = useState<string | null>(null);
  const noteToolRef = useRef<HTMLButtonElement>(null);

  // Whether the pinned question has reached the header, so it can take an edge
  // and cap its height only then (unstuck, it reads as part of the page).
  const stickyRef = useRef<HTMLDivElement>(null);
  const stuck = useIsStuck(stickyRef);
  const panel = isPanelQuestion(question);

  /* ─────────────────────────────── hints ────────────────────────────────── */
  const hintsEnabled = !bare && onHint !== undefined;
  const struck = useMemo(
    () => (hintsEnabled ? eliminatedOptions(question.id, question.solution, hintsUsed) : []),
    [hintsEnabled, question.id, question.solution, hintsUsed],
  );

  /* ──────────────────────────────── TTS ────────────────────────────────── */
  const germanText = useMemo(() => {
    const parts = [question.question];
    if (revealed && !panel) {
      for (const key of OPTION_KEYS) parts.push(question.options[key]);
    }
    return parts.join('. ');
  }, [question, revealed, panel]);

  const ttsPossible = settings.tts && isTtsAvailable();
  const [speaking, setSpeaking] = useState(false);

  const stopSpeaking = useCallback(() => {
    cancelSpeech();
    setSpeaking(false);
  }, []);

  const startSpeaking = useCallback((text: string) => {
    // `speakGerman` never throws and reports failure synchronously, so an
    // unavailable voice simply leaves the button in its idle state.
    const started = speakGerman(text, { onEnd: () => setSpeaking(false) });
    setSpeaking(started);
  }, []);

  // Autoplay + stop-on-change. Reading question 4 aloud must never continue over
  // question 5, so this cleanup runs on every question change regardless.
  const autoplay = ttsPossible && settings.ttsAutoplay;
  useEffect(() => {
    if (autoplay) startSpeaking(question.question);
    return () => {
      cancelSpeech();
      setSpeaking(false);
    };
  }, [autoplay, question.question, startSpeaking]);

  /* ───────────────────────── keyboard (desktop) ─────────────────────────── */
  const pick = useCallback(
    (key: OptionKey) => {
      if (answered || onAnswer === undefined) return;
      if (struck.includes(key)) return;
      onAnswer(key);
    },
    [answered, onAnswer, struck],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      // Never hijack typing in the note editor.
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) return;
      }

      if (event.key === 'Enter') {
        // Enter on another control (Again in 3, Read in German, a tool) is that control's.
        if (
          target instanceof HTMLElement &&
          !target.closest('[data-next]') &&
          target.closest('button, a, [role="button"]')
        ) {
          return;
        }
        if (answered && onNext !== undefined) {
          event.preventDefault();
          onNext();
        } else if (!answered && !revealed) {
          event.preventDefault();
          reveal();
        }
        return;
      }

      const digit = Number.parseInt(event.key, 10);
      if (!Number.isInteger(digit) || digit < 1 || digit > OPTION_KEYS.length) return;
      const key = OPTION_KEYS[digit - 1];
      if (key === undefined) return;
      if (!revealed) {
        event.preventDefault();
        reveal();
        return;
      }
      event.preventDefault();
      pick(key);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [answered, onNext, revealed, reveal, pick]);

  /* ───────────────────────────── rendering ─────────────────────────────── */

  const visualFor = (key: OptionKey): AnswerVisual => {
    if (answered) {
      if (key === question.solution) return 'correct';
      if (key === chosen) return 'wrong';
      return 'muted';
    }
    if (struck.includes(key)) return 'eliminated';
    if (key === chosen) return 'selected';
    return 'idle';
  };

  const optionText = (key: OptionKey): string => question.options[key];
  // One switch for question and answers: showing the answers in translation
  // by default would hand over the meaning the user is trying to learn.
  const optionTranslation = (key: OptionKey): string | null => {
    if (!translationOpen || panel || translation === undefined) return null;
    const value = translation.options[key];
    return value.trim().length > 0 ? value : null;
  };

  const translationAvailable = locale !== null && translation !== undefined;
  const hintOpen = hintsEnabled && (hintsUsed > 0 || hintOpenFor === question.id);
  const noteOpen = noteOpenFor === question.id;
  const lifetimeHints = progress?.hintsUsed ?? 0;

  return (
    <article className="flex min-h-full flex-col gap-3">
      {/* The verdict, spoken only: the answer rows show it. Present from the
          start, so it is announced when it fills. */}
      <p aria-live="polite" className="sr-only" data-testid="verdict">
        {answered && !bare ? verdictText(t, question, chosen === question.solution) : ''}
      </p>

      {/* ── the question, pinned under the session bar while the rest scrolls ── */}
      <div
        ref={stickyRef}
        data-testid="question-sticky"
        data-stuck={stuck ? 'true' : undefined}
        className={[
          // --pin-top: the session bar's height, set by the session.
          'sticky top-[var(--pin-top,0px)] z-20 -mx-4 bg-surface px-4 pb-1 pt-1',
          stuck ? 'max-h-[45dvh] overflow-y-auto border-b border-line shadow-sm' : '',
        ].join(' ')}
      >
        <div className="flex min-h-[28px] items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[13px] text-fg-muted" data-testid="question-meta">
            {t('q.number', { number: question.number })}
            {topic !== undefined && topic.length > 0 ? ` · ${topic}` : ''}
          </span>
          {!bare && !flagInHeader ? <FlagButton questionId={question.id} /> : null}
        </div>
        {/* The German text is always visible; a translation is an aid underneath. */}
        <h2 lang="de" dir="ltr" className="text-start text-[22px] font-bold leading-snug text-fg">
          {question.question}
        </h2>
        {translationOpen && translationAvailable ? (
          <section aria-label={t('a11y.translationBlock', { language: LOCALE_INFO[locale].endonym })}>
            <TranslationBlock locale={locale} className="mt-1 text-base leading-snug text-fg-muted">
              {translation.question}
            </TranslationBlock>
          </section>
        ) : null}
      </div>

      {question.image !== undefined ? (
        <img
          src={asset(question.image)}
          alt={t('q.imageAlt', { number: question.number })}
          className="mx-auto max-h-64 w-full rounded-xl border border-line object-contain"
          loading="lazy"
        />
      ) : null}

      {/* ── tools: one row, each a toggle ── */}
      {ttsPossible || (translationAvailable && !settings.alwaysShowTranslation) || hintsEnabled || !bare ? (
        <div className="flex gap-2" data-testid="question-tools">
          {ttsPossible ? (
            <ToolButton
              label={t('q.readAloud')}
              // A fixed name; aria-pressed says whether it is reading.
              pressed={speaking}
              onClick={() => (speaking ? stopSpeaking() : startSpeaking(germanText))}
            >
              <SpeakerIcon muted={speaking} />
            </ToolButton>
          ) : null}
          {translationAvailable && !settings.alwaysShowTranslation ? (
            <ToolButton
              label={LOCALE_INFO[locale].endonym}
              labelLang={locale}
              // The spoken name starts with the visible one (WCAG 2.5.3).
              ariaLabel={`${LOCALE_INFO[locale].endonym}: ${translationOpen ? t('q.hideTranslation') : t('q.showTranslation')}`}
              expanded={translationOpen}
              onClick={() => setTranslationOpenFor(translationOpen ? null : question.id)}
            >
              <GlobeIcon />
            </ToolButton>
          ) : null}
          {hintsEnabled ? (
            <ToolButton
              label={t('hint.button')}
              // First tap opens the panel with the warning; every further tap is
              // the next hint, as people expect from a Hint button. A hint cannot
              // be un-seen, so the tool never closes the panel.
              lockedOn={hintOpen}
              disabledLook={hintsUsed >= MAX_HINTS || answered}
              badge={lifetimeHints > 0 ? lifetimeHints : undefined}
              onClick={() => {
                if (!hintOpen) setHintOpenFor(question.id);
                else if (hintsUsed < MAX_HINTS && !answered) onHint?.();
              }}
            >
              <BulbIcon />
            </ToolButton>
          ) : null}
          {!bare ? (
            <ToolButton
              label={t('q.note')}
              buttonRef={noteToolRef}
              expanded={noteOpen}
              onClick={() => setNoteOpenFor(noteOpen ? null : question.id)}
            >
              <NoteGlyph className="h-5 w-5" />
            </ToolButton>
          ) : null}
        </div>
      ) : null}

      {hintOpen && onHint !== undefined ? (
        <HintPanel
          question={question}
          hintsUsed={Math.min(hintsUsed, MAX_HINTS)}
          lifetimeHints={lifetimeHints}
          disabled={answered}
          onHint={onHint}
          translatedHint={translationOpen ? (translation?.hint ?? null) : null}
          translationLocale={locale}
        />
      ) : null}

      {/* ── answers ── */}
      {!revealed ? (
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">{t('q.recallPrompt')}</p>
          <div className="flex gap-2">
            <Button onClick={reveal} className="flex-1">
              {t('q.showOptions')}
            </Button>
            {onSkip !== undefined ? (
              <Button variant="ghost" onClick={onSkip}>
                {t('q.skip')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-raised">
            {OPTION_KEYS.map((key) => (
              <li key={key}>
                <AnswerButton
                  optionKey={key}
                  text={optionText(key)}
                  translated={optionTranslation(key)}
                  translationLocale={locale}
                  visual={visualFor(key)}
                  disabled={answered || struck.includes(key) || onAnswer === undefined}
                  onSelect={pick}
                />
              </li>
            ))}
          </ul>
          {!answered && optionsRevealed === undefined && settings.recallFirst ? (
            <Button variant="ghost" onClick={hide} className="w-full text-sm">
              {t('q.hideOptions')}
            </Button>
          ) : null}
        </>
      )}

      {/* ── feedback below the answers, so they never move ── */}
      {answered && !bare ? (
        <FeedbackPanel
          question={question}
          correct={chosen === question.solution}
          streak={streak}
          translatedExplanation={translation?.explanation ?? null}
          translationLocale={locale}
          preferTranslation={translationOpen}
          requeueState={requeueState}
        />
      ) : null}

      {!bare ? (
        <NoteEditor
          questionId={question.id}
          open={noteOpen}
          onOpenChange={(open) => {
            setNoteOpenFor(open ? question.id : null);
            // The editor's buttons vanish on close; focus goes back to the Note tool. Without scrolling: the tool may sit under the pinned question, and the view should stay put.
            if (!open) requestAnimationFrame(() => noteToolRef.current?.focus({ preventScroll: true }));
          }}
        />
      ) : null}

      {/* `autoFocus` fires on the mount that follows grading: it brings Next into
          view and makes the Enter shortcut discoverable instead of secret. */}
      {answered && onNext !== undefined ? (
        <div className="mt-auto flex gap-2 pt-1">
          {requeueState === 'offer' && onRequeue !== undefined ? (
            <button
              type="button"
              onClick={onRequeue}
              aria-label={t('fb.requeue')}
              className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent-soft px-3 text-base font-semibold text-accent"
            >
              <AgainIcon />
              {t('fb.requeue.short')}
            </button>
          ) : null}
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <Button autoFocus data-next="" onClick={onNext} className="min-h-[50px] flex-1 scroll-mb-28 font-semibold">
            {nextLabel ?? t('q.next')}
          </Button>
        </div>
      ) : null}
    </article>
  );
}

/** One of the card's tools: an icon over a short label, tinted while on. */
function ToolButton({
  label,
  labelLang,
  ariaLabel,
  pressed,
  expanded,
  lockedOn = false,
  disabledLook = false,
  badge,
  buttonRef,
  onClick,
  children,
}: {
  readonly label: string;
  readonly labelLang?: string;
  readonly ariaLabel?: string;
  readonly pressed?: boolean;
  readonly expanded?: boolean | undefined;
  /** Shown as on, but no longer a toggle. */
  readonly lockedOn?: boolean;
  /** Nothing more to give (all hints used, or answered). */
  readonly disabledLook?: boolean;
  /** A small count on the icon, e.g. hints used on this question before. */
  readonly badge?: number | undefined;
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly onClick: () => void;
  readonly children: ReactNode;
}): ReactNode {
  const { formatNumber } = useT();
  const on = pressed === true || expanded === true || lockedOn;
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-disabled={disabledLook ? true : undefined}
      className={[
        'relative flex min-h-touch min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-accent transition-colors',
        on ? 'bg-accent-soft ring-[1.5px] ring-inset ring-accent' : 'bg-surface-raised',
      ].join(' ')}
    >
      {children}
      {badge !== undefined ? (
        <span
          aria-hidden="true"
          className="absolute end-2 top-1 min-w-[1.1rem] rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-accent-fg tabular-nums"
        >
          {formatNumber(badge)}
        </span>
      ) : null}
      <span
        lang={labelLang}
        className={['max-w-full truncate text-[11.5px]', on ? 'font-semibold text-accent' : 'text-fg'].join(' ')}
      >
        {label}
      </span>
    </button>
  );
}

function ToolSvg({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function GlobeIcon(): ReactNode {
  return (
    <ToolSvg>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5S9.5 6.1 12 3.5z" />
    </ToolSvg>
  );
}

function BulbIcon(): ReactNode {
  return (
    <ToolSvg>
      <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" />
    </ToolSvg>
  );
}

function AgainIcon(): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="h-[18px] w-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" />
    </svg>
  );
}

function SpeakerIcon({ muted }: { readonly muted: boolean }): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 9v6h3l5 4V5L7 9H4Z" />
      {muted ? <path d="M16 9l4 6M20 9l-4 6" /> : <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />}
    </svg>
  );
}
