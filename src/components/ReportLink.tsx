import type { ReactNode } from 'react';
import { useT } from '@/i18n/useT';
import { useSettings } from '@/store';
import { reportContext, reportMailto } from '@/lib/problemReport';
import { ReportAction, useReportLabels } from '@/components/ReportAction';
import type { Question } from '@/types';

/**
 * "Report this question": a quiet link under an answered question that opens a
 * pre-filled email naming the question, so a wrong answer, wording or
 * translation can be fixed without the visitor having to describe which one.
 */
export function ReportQuestionLink({ question }: { readonly question: Question }): ReactNode {
  const { t } = useT();
  const labels = useReportLabels();
  const { uiLocale, translation, state } = useSettings();
  const href = reportMailto(
    t('q.report.subject', { id: question.id }),
    t('q.report.prompt'),
    reportContext({ uiLocale, translation, state }),
    [`Question: ${question.id}`, `“${question.question}”`],
  );
  return (
    <ReportAction
      href={href}
      labels={labels}
      align="end"
      testId="report-question"
      className="inline-flex min-h-touch items-center text-[13px] text-fg-muted underline underline-offset-2"
    >
      {t('q.report')}
    </ReportAction>
  );
}
