// Practice streak, as the first row of the dashboard's Activity card: the run
// in words, the best run, and the last seven days, with a dot under each day a
// mock exam was taken (the attempts themselves are listed under it).
//
// FORM. Two states per day (practised or not) is status, not a scale, so this
// is a row of seven day marks — not a calendar. The previous six-week grid spent
// ~400px saying "3 days". The row is laid out by writing direction, so under
// `dir="rtl"` today sits at the inline end on the left, as an RTL reader expects
// of "most recent last".
//
// COLOUR. Practised = accent fill, not practised = outlined. Fill vs outline
// survives greyscale and CVD, and every mark shows its weekday initial.
//
// A11Y. One `role="img"` with a summary label instead of seven announced marks;
// the streak and best run are visible as text, today is the ringed mark, and
// the summary counts the mock days the dots stand for.

import { useT } from '@/i18n/useT';
import { dayKey } from '@/lib/db';
import type { MockResult, PracticeDays } from '@/types';

/** A `YYYY-MM-DD` key as a whole number of days, so streaks are DST-proof. */
function dayNumberOfKey(key: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (match === null) return null;
  const [, year, month, day] = match;
  if (year === undefined || month === undefined || day === undefined) return null;
  return Date.UTC(Number(year), Number(month) - 1, Number(day)) / 86_400_000;
}

/** Local midnight `n` days before `from`. */
function shiftDays(from: number, n: number): Date {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d;
}

function countBack(practiceDays: PracticeDays, from: Date): number {
  let streak = 0;
  for (;;) {
    const d = new Date(from);
    d.setDate(d.getDate() - streak);
    if (practiceDays[dayKey(d.getTime())] !== true) return streak;
    streak += 1;
  }
}

/**
 * Consecutive days up to today — or up to yesterday when today has not been
 * practised yet, because a streak is not broken until the day is actually over.
 */
export function currentStreak(practiceDays: PracticeDays, today: number): number {
  const start = shiftDays(today, 0);
  if (practiceDays[dayKey(start.getTime())] === true) return countBack(practiceDays, start);
  return countBack(practiceDays, shiftDays(today, 1));
}

/** Longest run anywhere in the record, not just inside the visible window. */
export function bestStreak(practiceDays: PracticeDays): number {
  const numbers = Object.keys(practiceDays)
    .filter((key) => practiceDays[key] === true)
    .map(dayNumberOfKey)
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);

  let best = 0;
  let run = 0;
  let previous: number | null = null;
  for (const n of numbers) {
    run = previous !== null && n === previous + 1 ? run + 1 : 1;
    if (run > best) best = run;
    previous = n;
  }
  return best;
}

/**
 * The days to show as practised: every day an answer was recorded, plus every
 * day a mock exam was finished. A mock goes through `finishMock`, not
 * `answer()`, so it never marks a practice day of its own; a day spent on a
 * mock exam is still a day of practice. Read-only: nothing stored changes.
 */
export function practisedDays(practiceDays: PracticeDays, mocks: readonly MockResult[]): PracticeDays {
  if (mocks.length === 0) return practiceDays;
  const out: Record<string, true> = {};
  for (const [day, flag] of Object.entries(practiceDays)) if (flag === true) out[day] = true;
  for (const mock of mocks) out[dayKey(mock.finishedAt)] = true;
  return out;
}

const VISIBLE_DAYS = 7;

export interface StreakStripProps {
  readonly practiceDays: PracticeDays;
  /** Injectable so tests are not clock-dependent. */
  readonly today: number;
  /** Mock exams, to dot the days they were taken on. */
  readonly mocks?: readonly MockResult[];
}

export function StreakStrip({ practiceDays, today, mocks = [] }: StreakStripProps) {
  const { t, formatDate, formatList } = useT();

  const end = shiftDays(today, 0);
  const days: readonly Date[] = Array.from({ length: VISIBLE_DAYS }, (_, i) =>
    shiftDays(end.getTime(), VISIBLE_DAYS - 1 - i),
  );
  const practisedToday = practiceDays[dayKey(end.getTime())] === true;
  const current = currentStreak(practiceDays, today);
  const best = bestStreak(practiceDays);
  const todayText = t(practisedToday ? 'dash.streak.today' : 'dash.streak.notToday');
  const mockDays = new Set(mocks.map((m) => dayKey(m.finishedAt)));
  const mockDaysShown = days.filter((date) => mockDays.has(dayKey(date.getTime()))).length;

  const summary = formatList([
    t('dash.streak.days', { count: current }),
    t('dash.streak.best', { count: best }),
    todayText,
    ...(mockDaysShown > 0 ? [t('dash.streak.mockDays', { count: mockDaysShown })] : []),
  ]);

  return (
    <div className="flex min-h-touch items-center gap-3 py-3" data-testid="streak-row">
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"
      >
        <FlameIcon />
      </span>
      <p className="min-w-0 flex-1 leading-tight">
        <span className="block text-[15px] font-semibold text-fg">{t('dash.streak.days', { count: current })}</span>
        <span className="block text-xs text-fg-muted">{t('dash.streak.best', { count: best })}</span>
      </p>

      <ol
        role="img"
        aria-label={t('a11y.chartDescription', { description: summary })}
        className="flex shrink-0 gap-[3px]"
      >
        {days.map((date, i) => {
          const key = dayKey(date.getTime());
          const practised = practiceDays[key] === true;
          const isToday = i === VISIBLE_DAYS - 1;
          return (
            <li key={key} aria-hidden="true" className="flex flex-col items-center gap-[5px]">
              <span
                data-practised={practised ? 'true' : 'false'}
                data-today={isToday ? 'true' : undefined}
                className={[
                  'flex h-[22px] w-[22px] items-center justify-center rounded-full text-[10px] font-semibold',
                  practised ? 'bg-accent text-accent-fg' : 'border border-line text-fg-muted',
                  isToday ? 'ring-2 ring-accent ring-offset-1 ring-offset-surface-raised' : '',
                ].join(' ')}
              >
                {formatDate(date, { weekday: 'narrow' })}
              </span>
              {/* A mock that day; the space is kept either way so the marks line up. */}
              <span
                data-mock={mockDays.has(key) ? 'true' : undefined}
                className={`h-1 w-1 rounded-full ${mockDays.has(key) ? 'bg-fg' : ''}`}
              />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function FlameIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="h-[18px] w-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 21c-3.6 0-6-2.4-6-5.6 0-3.5 3-5.4 3.6-8.9C12 8 13 10 13 12c1-.5 1.8-1.6 2-3 1.8 1.6 3 3.8 3 6.3C18 18.6 15.6 21 12 21z" />
    </svg>
  );
}
