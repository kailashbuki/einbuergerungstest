import { useState, type ReactNode } from 'react';
import { useT } from '@/i18n/useT';
import type { Question } from '@/types';
import { FeedbackDialog } from './FeedbackDialog';

/**
 * "Report this question": a quiet link under an answered question that opens
 * the feedback form about that question, so a wrong answer, wording or
 * translation can be fixed without the visitor having to say which one.
 */
export function ReportQuestionLink({ question }: { readonly question: Question }): ReactNode {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="report-question"
        className="inline-flex min-h-touch items-center text-[13px] text-fg-muted underline underline-offset-2"
      >
        {t('q.report')}
      </button>
      {open ? (
        <FeedbackDialog
          title={t('q.report')}
          subject={t('q.report.subject', { id: question.id })}
          prompt={t('q.report.prompt')}
          details={[`Question: ${question.id}`, `“${question.question}”`]}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
