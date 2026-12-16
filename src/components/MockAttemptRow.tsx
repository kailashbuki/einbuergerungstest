// One past mock exam as a row: date, the Bundesland when it differs from the
// current one, the score, and passed or failed. Shared by the Dashboard history
// and the mock exam intro, so both read the same way.

import { Link } from 'react-router-dom';
import { STATES_BY_CODE } from '@/data/states';
import { useT } from '@/i18n/useT';
import type { MockResult, StateCode } from '@/types';

export interface MockAttemptRowProps {
  readonly mock: MockResult;
  /** The current Bundesland; an attempt from another one is labelled. */
  readonly state: StateCode | null;
}

export function MockAttemptRow({ mock, state }: MockAttemptRowProps) {
  const { t, formatNumber, formatDate } = useT();
  return (
    <li>
      <Link to={`/review/${mock.id}`} className="flex min-h-touch items-center justify-between gap-3 py-2">
        <span className="min-w-0">
          <span className="block text-[15px] text-fg">
            {formatDate(mock.finishedAt, { day: 'numeric', month: 'short', year: 'numeric' })}
          </span>
          {/* A score from another Bundesland is not comparable, so say which one it was. */}
          {mock.state !== state ? (
            <span className="block text-xs text-fg-muted">
              <bdi>{STATES_BY_CODE[mock.state].name}</bdi>
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-[15px] font-medium tabular-nums text-fg">
            {t('common.of', { current: formatNumber(mock.correct), total: formatNumber(mock.total) })}
          </span>
          <span className={`text-xs font-medium ${mock.passed ? 'text-correct' : 'text-wrong'}`}>
            {t(mock.passed ? 'mock.passed' : 'mock.failed')}
          </span>
        </span>
      </Link>
    </li>
  );
}
