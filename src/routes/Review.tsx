// Post-exam review: the one screen where a mock exam actually teaches
// something. Unlike `MockExam.tsx`, explanations and translations are always
// available here — `mockTranslations`/"German only" is a rule about the exam
// simulation, not about learning from it afterwards, which is why this file
// ignores that setting entirely and only respects the user's translation
// *language* choice (`settings.translation`).

import { ReportQuestionLink } from '@/components/ReportLink';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { asset } from '@/config/paths';
import { activeTranslationLocale } from '@/i18n/dir';
import { loadQuestionTranslations, LOCALE_INFO } from '@/i18n/index';
import { TranslationBlock } from '@/components/ui/TranslationBlock';
import { Button } from '@/components/ui/Button';
import { useMocks, useProgress, useSettings } from '@/store';
import { LEGAL } from '@/config/legal';
import { outlookFor, readinessScore } from '@/lib/readiness';
import { questionById } from '@/lib/deck';
import { MOCK_PASS_MARK } from '@/lib/mockExam';
import type { AnswerRecord, MockResult, OptionKey, Question, QuestionId, QuestionTranslations } from '@/types';

type Filter = 'all' | 'wrong' | 'skipped';

const FILTERS: readonly { readonly key: Filter; readonly labelKey: string }[] = [
  { key: 'all', labelKey: 'mock.filter.all' },
  { key: 'wrong', labelKey: 'mock.filter.wrong' },
  { key: 'skipped', labelKey: 'mock.filter.skipped' },
];

function matchesFilter(answer: AnswerRecord, filter: Filter): boolean {
  if (filter === 'all') return true;
  if (filter === 'skipped') return answer.chosen === null;
  return answer.chosen !== null && !answer.correct;
}

/** `mock.duration` wants a rendered string, not a raw ms value; composes the two `time.*` keys the table already has rather than inventing a new one. */
function formatDuration(
  ms: number,
  t: (key: string, params?: Readonly<Record<string, string | number>>) => string,
): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes <= 0) return t('time.seconds', { count: seconds });
  return `${t('time.minutes', { count: minutes })} ${t('time.seconds', { count: seconds })}`;
}

interface AnswerRowProps {
  readonly answer: AnswerRecord;
  readonly question: Question;
  readonly translationLocale: ReturnType<typeof activeTranslationLocale>;
  readonly translations: QuestionTranslations | null;
}

function AnswerRow({ answer, question, translationLocale, translations }: AnswerRowProps) {
  const { t } = useT();
  const translation = translationLocale !== null ? translations?.[question.id] : undefined;

  const chosenLabel = (key: OptionKey | null): string => {
    if (key === null) return t('mock.noAnswer');
    return question.options[key];
  };

  return (
    <li className="rounded-xl bg-surface-raised p-4">
      <div className="flex items-start gap-3">
        {/* Right or wrong at a glance; the answer lines below say it in words. */}
        <span
          aria-hidden="true"
          className={[
            'mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full text-accent-fg',
            answer.correct ? 'bg-correct' : 'bg-wrong',
          ].join(' ')}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {answer.correct ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M6 6l12 12M18 6L6 18" />}
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <p lang="de" dir="ltr" className="text-start text-[15px] font-semibold leading-snug text-fg">
            {question.question}
          </p>
          {/* As in the drill: the translation is muted text under the German, not a box. */}
          {translationLocale !== null && translation !== undefined && (
            <TranslationBlock locale={translationLocale} className="mt-0.5 text-sm leading-snug text-fg-muted">
              <span className="sr-only">
                {t('a11y.translationBlock', { language: LOCALE_INFO[translationLocale].endonym })}
              </span>
              <p>{translation.question}</p>
            </TranslationBlock>
          )}
        </div>
      </div>

      {question.image !== undefined && (
        <img
          src={asset(question.image)}
          alt={t('q.imageAlt', { number: question.number })}
          className="mt-2 max-w-full rounded-lg"
        />
      )}

      <dl className="mt-3 space-y-1 text-sm">
        <div className="flex flex-wrap items-baseline gap-1">
          <dt className="text-fg-muted">{t('mock.yourAnswer')}:</dt>
          <dd
            lang={answer.chosen === null ? undefined : 'de'}
            dir={answer.chosen === null ? undefined : 'ltr'}
            className={answer.correct ? 'text-correct' : 'text-wrong'}
          >
            {chosenLabel(answer.chosen)}
          </dd>
        </div>
        {!answer.correct && (
          <div className="flex flex-wrap items-baseline gap-1">
            <dt className="text-fg-muted">{t('mock.correctAnswer')}:</dt>
            <dd lang="de" dir="ltr" className="text-correct">
              {question.options[question.solution]}
            </dd>
          </div>
        )}
      </dl>

      {question.explanation.length > 0 && (
        <p lang="de" dir="ltr" className="mt-2 text-start text-sm text-fg">
          {question.explanation}
        </p>
      )}

      {translationLocale !== null && translation !== undefined && translation.explanation.length > 0 && (
        <TranslationBlock locale={translationLocale} className="mt-0.5 text-sm text-fg-muted">
          {translation.explanation}
        </TranslationBlock>
      )}
      <div className="flex justify-end">
        <ReportQuestionLink question={question} />
      </div>
    </li>
  );
}

/** Every question not answered correctly — wrong or skipped — in paper order. */
export function missedQuestionIds(result: Pick<MockResult, 'answers'>): readonly QuestionId[] {
  return result.answers.filter((a) => !a.correct).map((a) => a.questionId);
}

/** The drill of exactly those questions: `Session`'s `scope=ids` takes a comma-separated list. */
export function drillHref(ids: readonly QuestionId[]): string {
  return `/drill/run?${new URLSearchParams({ scope: 'ids', ids: ids.join(',') }).toString()}`;
}

function findResult(mocks: readonly MockResult[], mockId: string | undefined): MockResult | undefined {
  if (mockId === undefined) return undefined;
  return mocks.find((m) => m.id === mockId);
}

/**
 * A thank-you with a donation link, under the score of the learner's latest mock
 * exam when it was passed and the readiness verdict is "Very likely to pass".
 * The request is tied to a success the learner has just seen for themselves;
 * anyone still struggling never sees it. Older attempts don't show it again.
 */
function SupportThanks() {
  const { t } = useT();
  return (
    <div className="mt-3 rounded-xl bg-surface-raised p-4" data-testid="support-thanks">
      <p className="text-[15px] text-fg">{t('support.thanks')}</p>
      <a
        href={LEGAL.donate}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 inline-flex min-h-touch items-center gap-1 text-[15px] font-medium text-accent"
      >
        <span aria-hidden="true">❤️</span>
        {t('support.donate')}
        <span aria-hidden="true">↗</span>
        <span className="sr-only"> (PayPal)</span>
      </a>
    </div>
  );
}

export default function Review() {
  const { mockId } = useParams<{ mockId: string }>();
  const { t } = useT();
  const mocks = useMocks();
  const settings = useSettings();
  const progress = useProgress();

  const result = findResult(mocks, mockId);
  const [filter, setFilter] = useState<Filter>('all');
  const [translations, setTranslations] = useState<QuestionTranslations | null>(null);

  // Review is not gated by `mockTranslations` — that setting only governs the
  // exam simulation itself. Here only the user's chosen translation language matters.
  const translationLocale = activeTranslationLocale(settings.translation);

  useEffect(() => {
    if (translationLocale === null) {
      setTranslations(null);
      return;
    }
    let cancelled = false;
    void loadQuestionTranslations(translationLocale).then((loaded) => {
      if (!cancelled) setTranslations(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [translationLocale]);

  const filteredAnswers = useMemo(() => {
    if (result === undefined) return [];
    return result.answers.filter((a) => matchesFilter(a, filter));
  }, [result, filter]);

  // A shared or stale `/review/:mockId` link (or one from a device whose data never
  // synced here) must degrade gracefully, not throw on `undefined`.
  if (result === undefined) {
    return (
      <div className="mx-auto max-w-md p-4 text-center">
        <h1 className="text-2xl font-semibold text-fg">{t('err.notFound.title')}</h1>
        <p className="mt-2 text-fg-muted">{t('err.notFound.desc')}</p>
        <Link to="/" className="mt-4 inline-block">
          <Button variant="primary">{t('err.notFound.home')}</Button>
        </Link>
      </div>
    );
  }

  const latest = mocks.reduce<MockResult | undefined>(
    (a, m) => (a === undefined || m.finishedAt > a.finishedAt ? m : a),
    undefined,
  );
  const askForSupport =
    result.passed &&
    latest?.id === result.id &&
    outlookFor(readinessScore(result.state, progress, Date.now()).passChance) === 'veryLikely';
  const neededMore = Math.max(0, MOCK_PASS_MARK - result.correct);
  const missedIds = missedQuestionIds(result);
  const counts: Readonly<Record<Filter, number>> = {
    all: result.answers.length,
    wrong: result.answers.filter((a) => matchesFilter(a, 'wrong')).length,
    skipped: result.answers.filter((a) => matchesFilter(a, 'skipped')).length,
  };

  return (
    <div className="mx-auto max-w-md px-4 pb-4 pt-5">
      <h1 className="text-[34px] font-bold leading-tight text-fg">{t('mock.review.title')}</h1>

      <div className="mt-3 rounded-xl bg-surface-raised p-4">
        <p className="text-[22px] font-bold text-fg">
          {t('mock.result', { correct: result.correct, total: result.total })}
        </p>
        <p
          className={[
            'mt-1 inline-flex rounded-full px-2.5 py-0.5 text-sm font-semibold',
            result.passed ? 'bg-correct/10 text-correct' : 'bg-wrong/10 text-wrong',
          ].join(' ')}
        >
          {result.passed ? t('mock.passed') : t('mock.failed')}
        </p>
        {!result.passed && (
          <p className="mt-1 text-sm text-fg-muted">{t('mock.needed', { pass: MOCK_PASS_MARK, count: neededMore })}</p>
        )}
        <p className="mt-2 text-sm text-fg-muted">
          {t('mock.duration', { duration: formatDuration(result.durationMs, t) })}
        </p>
      </div>

      {askForSupport ? <SupportThanks /> : null}

      {missedIds.length > 0 && (
        <Link
          to={drillHref(missedIds)}
          className="mt-3 inline-flex min-h-[50px] w-full items-center justify-center rounded-xl bg-accent px-5 py-3 text-base font-semibold text-accent-fg hover:opacity-90 active:opacity-80"
        >
          {t('mock.drillWrong', { count: missedIds.length })}
        </Link>
      )}

      <div className="mt-4 flex gap-0.5 rounded-xl bg-line/70 p-0.5" role="group" aria-label={t('mock.review.title')}>
        {FILTERS.map(({ key, labelKey }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={[
              'min-h-touch flex-1 rounded-lg px-2 text-[13px] transition-colors',
              filter === key ? 'bg-surface-raised font-semibold text-fg shadow-sm' : 'font-medium text-fg',
            ].join(' ')}
          >
            {t(labelKey)} <span className="tabular-nums text-fg-muted">{counts[key]}</span>
          </button>
        ))}
      </div>

      {filteredAnswers.length === 0 && filter !== 'all' ? (
        <p className="mt-4 rounded-xl bg-surface-raised p-4 text-center text-[15px] text-fg-muted" role="status">
          {t(filter === 'wrong' ? 'mock.filter.empty.wrong' : 'mock.filter.empty.skipped')}
        </p>
      ) : null}

      <ul className="mt-4 space-y-3">
        {filteredAnswers.map((answer) => {
          const question = questionById(answer.questionId);
          if (question === undefined) return null;
          return (
            <AnswerRow
              key={answer.questionId}
              answer={answer}
              question={question}
              translationLocale={translationLocale}
              translations={translations}
            />
          );
        })}
      </ul>
    </div>
  );
}
