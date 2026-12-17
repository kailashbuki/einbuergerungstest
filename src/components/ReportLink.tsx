import type { ReactNode } from 'react';
import { useT } from '@/i18n/useT';
import { useSettings } from '@/store';
import { reportContext, reportMailto } from '@/lib/problemReport';
import type { Question } from '@/types';

/**
 * "Report this question": a quiet link under an answered question that opens a
 * pre-filled email naming the question, so a wrong answer, wording or
 * translation can be fixed without the visitor having to describe which one.
 */
export function ReportQuestionLink({ question }: { readonly question: Question }): ReactNode {
  const { t } = useT();
  const { uiLocale, translation, state } = useSettings();
  const href = reportMailto(
    t('q.report.subject', { id: question.id }),
    t('q.report.prompt'),
    reportContext({ uiLocale, translation, state }),
    [`Question: ${question.id}`, `“${question.question}”`],
  );
  return (
    <a
      href={href}
      data-testid="report-question"
      className="inline-flex min-h-touch items-center text-[13px] text-fg-muted underline underline-offset-2"
    >
      {t('q.report')}
    </a>
  );
}
