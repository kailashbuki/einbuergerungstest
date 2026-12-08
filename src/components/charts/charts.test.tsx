// jsdom has no IndexedDB, and `@/lib/db` is imported transitively by
// StreakStrip (`dayKey`); this installs an in-memory implementation on
// globalThis and must come before anything that opens the database.
import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { FocusList, MasteryOverview, ReadinessCard, StreakStrip, bestStreak, currentStreak } from './index';
import type { FocusRow, MasteryCell, MasteryGroup } from './index';
import { I18nProvider } from '@/i18n/useT';
import { dayKey } from '@/lib/db';
import { PASS_MARK, readinessScore, type Readiness } from '@/lib/readiness';
import type { MasteryBucket, MockResult, PracticeDays } from '@/types';

function renderChart(ui: ReactElement) {
  return render(
    <I18nProvider initialLocale="en">
      <MemoryRouter>{ui}</MemoryRouter>
    </I18nProvider>,
  );
}

/** Everything that claims to be a chart must ship one of these. */
function chartDescriptions(): readonly string[] {
  return screen
    .queryAllByText(/^Chart: /)
    .map((el) => el.textContent ?? '')
    .concat(
      screen
        .queryAllByRole('img')
        .map((el) => el.getAttribute('aria-label') ?? '')
        .filter((label) => label.startsWith('Chart: ')),
    );
}

/* ───────────────────────────── ReadinessCard ───────────────────────────── */

describe('ReadinessCard', () => {
  const borderline: Readiness = { ...readinessScore('BW', {}), score: 19.4, band: 'borderline' };
  const mock = (correct: number): MockResult => ({
    id: 'm',
    state: 'BW',
    startedAt: 0,
    finishedAt: 1,
    durationMs: 1,
    answers: [],
    correct,
    total: 33,
    passed: correct >= PASS_MARK,
  });

  function renderCard(over: Partial<Parameters<typeof ReadinessCard>[0]> = {}) {
    return renderChart(
      <ReadinessCard
        readiness={borderline}
        sessionsToReady={4}
        lastMock={mock(25)}
        deckSize={310}
        action={<a href="/x">Go</a>}
        {...over}
      />,
    );
  }

  it('shows the score to one decimal, never rounded up across the pass mark', () => {
    renderCard({ readiness: { ...borderline, score: 16.6, band: 'notReady' } });
    expect(screen.getByText('16.6')).toBeInTheDocument();
    expect(screen.queryByText('17')).toBeNull();
    expect(screen.getByText('Not ready yet')).toBeInTheDocument();
  });

  it('carries the pass mark as a visible reference, not a colour change', () => {
    renderCard();
    expect(screen.getAllByText(new RegExp(`Pass mark: ${PASS_MARK}`)).length).toBeGreaterThanOrEqual(1);
  });

  it('puts the last mock next to the prediction and says why they differ', () => {
    renderCard();
    expect(screen.getByText('Last mock exam')).toBeInTheDocument();
    expect(screen.getByText('25 of 33')).toBeInTheDocument();
    expect(screen.getByText('Passed')).toBeInTheDocument();
    expect(screen.getByText(/covers all 310 questions.*one random draw of 33/)).toBeInTheDocument();
  });

  it('says so plainly when no mock has been taken', () => {
    renderCard({ lastMock: undefined });
    expect(screen.getByText('Not taken yet')).toBeInTheDocument();
  });

  it('states the sessions to go, or that the user is ready', () => {
    renderCard();
    expect(screen.getByText('about 4 sessions')).toBeInTheDocument();
  });

  it('does not claim "ready" when the estimate is missing below the ready bands', () => {
    renderCard({ sessionsToReady: null });
    expect(screen.queryByText('You are ready now.')).toBeNull();
    expect(screen.getByText('Not enough data yet')).toBeInTheDocument();
  });

  it('renders the action it is given', () => {
    renderCard();
    expect(screen.getByRole('link', { name: 'Go' })).toBeInTheDocument();
  });

  it('exposes a progressbar and a text alternative carrying the same conclusion', () => {
    renderCard();
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuemax', '33');
    expect(bar).toHaveAttribute('aria-valuenow', '19.4');
    const [description] = chartDescriptions();
    expect(description).toContain('19.4 of 33');
    expect(description).toContain(`Pass mark: ${PASS_MARK}`);
    expect(description).toContain('Borderline');
  });
});

/* ───────────────────────────── FocusList ───────────────────────────── */

describe('FocusList', () => {
  const rows: readonly FocusRow[] = [
    { key: 'a', label: 'General', detail: '171 questions · 48% strong', gain: 7.06, to: '/drill/run?scope=category&category=general' },
    { key: 'b', label: 'Your flagged questions', detail: '2 questions you marked', gain: 0.25, to: '/drill/run?scope=flagged', tag: 'Flagged' },
  ];

  it('labels every row with its points to gain, to one decimal', () => {
    renderChart(<FocusList rows={rows} emptyText="empty" />);
    expect(screen.getByText('+7.1')).toBeInTheDocument();
    expect(screen.getByText('+0.3')).toBeInTheDocument();
  });

  it('makes each whole row a link straight into its drill, named with the gain', () => {
    renderChart(<FocusList rows={rows} emptyText="empty" />);
    const link = screen.getByRole('link', { name: 'General: about 7.1 more exam points if mastered' });
    expect(link).toHaveAttribute('href', '/drill/run?scope=category&category=general');
  });

  it('spells out the tag instead of relying on colour', () => {
    renderChart(<FocusList rows={rows} emptyText="empty" />);
    expect(screen.getByText('Flagged')).toBeInTheDocument();
  });

  it('shows the empty text instead of a list when there is nothing to gain', () => {
    renderChart(<FocusList rows={[]} emptyText="All done." />);
    expect(screen.getByText('All done.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('exposes a text alternative listing every row', () => {
    renderChart(<FocusList rows={rows} emptyText="empty" />);
    const [description] = chartDescriptions();
    expect(description).toContain('General: +7.1');
    expect(description).toContain('Your flagged questions: +0.3');
  });
});

/* ───────────────────────────── MasteryOverview ───────────────────────────── */

describe('MasteryOverview', () => {
  function cells(count: number, bucket: MasteryBucket, offset = 0): readonly MasteryCell[] {
    return Array.from({ length: count }, (_, i) => ({
      id: `F${String(offset + i + 1).padStart(3, '0')}`,
      number: offset + i + 1,
      bucket,
    }));
  }

  const groups: readonly MasteryGroup[] = [
    { key: 'federal', label: 'Federal questions', cells: [...cells(4, 'mastered'), ...cells(2, 'new', 4)] },
    { key: 'state', label: 'Baden-Württemberg', cells: cells(10, 'learning', 300), outlined: true },
  ];

  it('renders each group as its own labelled grid, sharing one column count', () => {
    renderChart(<MasteryOverview groups={groups} />);
    const federal = screen.getByRole('list', { name: 'Federal questions' });
    const state = screen.getByRole('list', { name: 'Baden-Württemberg' });
    expect(within(federal).getAllByRole('listitem')).toHaveLength(6);
    expect(within(state).getAllByRole('listitem')).toHaveLength(10);
    // Equal cells for equal questions: the state group is not drawn bigger.
    expect(federal.style.gridTemplateColumns).toBe(state.style.gridTemplateColumns);
  });

  it('outlines only the group that asks for it', () => {
    renderChart(<MasteryOverview groups={groups} />);
    const [stateCell] = within(screen.getByRole('list', { name: 'Baden-Württemberg' })).getAllByRole('listitem');
    const [federalCell] = within(screen.getByRole('list', { name: 'Federal questions' })).getAllByRole('listitem');
    expect(stateCell?.className).toMatch(/ring-1/);
    expect(federalCell?.className).not.toMatch(/ring-1/);
  });

  it('labels every cell with its question number and bucket', () => {
    renderChart(<MasteryOverview groups={groups} />);
    expect(screen.getByLabelText('Question 1, Mastered')).toBeInTheDocument();
    expect(screen.getByLabelText('Question 5, New')).toBeInTheDocument();
    expect(screen.getByLabelText('Question 301, Learning')).toBeInTheDocument();
  });

  it('shows the exact count per bucket across all groups, so colour is never load-bearing', () => {
    const { container } = renderChart(<MasteryOverview groups={groups} />);
    const values = [...container.querySelectorAll('dl dd')].map((el) => el.textContent);
    // Order: mastered, familiar, learning, new.
    expect(values).toEqual(['4', '0', '10', '2']);
  });

  it('exposes a text alternative per group', () => {
    renderChart(<MasteryOverview groups={groups} />);
    const descriptions = chartDescriptions();
    expect(descriptions).toHaveLength(2);
    expect(descriptions[0]).toContain('Mastered: 4');
    expect(descriptions[0]).toContain('New: 2');
    expect(descriptions[1]).toContain('Learning: 10');
  });

  it('keeps cells inert: no link inside the grid', () => {
    renderChart(<MasteryOverview groups={groups} note="note" />);
    expect(within(screen.getByRole('list', { name: 'Federal questions' })).queryByRole('link')).toBeNull();
    expect(screen.getByText('note')).toBeInTheDocument();
  });
});

/* ───────────────────────────── streak ───────────────────────────── */

describe('streak maths', () => {
  const day = 86_400_000;
  const today = new Date(2026, 8, 24, 12, 0, 0).getTime();

  function daysAgo(...offsets: readonly number[]): PracticeDays {
    const out: Record<string, true> = {};
    for (const n of offsets) out[dayKey(today - n * day)] = true;
    return out;
  }

  it('counts a run that ends today', () => {
    expect(currentStreak(daysAgo(0, 1, 2), today)).toBe(3);
  });

  it('does not break the streak until the day is actually over', () => {
    expect(currentStreak(daysAgo(1, 2, 3), today)).toBe(3);
  });

  it('is zero once a whole day has been missed', () => {
    expect(currentStreak(daysAgo(2, 3), today)).toBe(0);
  });

  it('finds the best run anywhere in the record', () => {
    expect(bestStreak(daysAgo(0, 1, 20, 21, 22, 23))).toBe(4);
  });

  it('ignores keys that are not day keys', () => {
    expect(bestStreak({ nonsense: true } as unknown as PracticeDays)).toBe(0);
  });
});

describe('StreakStrip', () => {
  const day = 86_400_000;
  const today = new Date(2026, 8, 24, 12, 0, 0).getTime();
  const practiceDays: PracticeDays = {
    [dayKey(today)]: true,
    [dayKey(today - day)]: true,
    [dayKey(today - 2 * day)]: true,
    // Outside the visible week, but part of the best run.
    [dayKey(today - 20 * day)]: true,
    [dayKey(today - 21 * day)]: true,
    [dayKey(today - 22 * day)]: true,
    [dayKey(today - 23 * day)]: true,
  };

  it('states the streak, the best run and today in words', () => {
    renderChart(<StreakStrip practiceDays={practiceDays} today={today} />);
    expect(screen.getByText('3 days')).toBeInTheDocument();
    expect(screen.getByText('Best: 4 days')).toBeInTheDocument();
    expect(screen.getByText('Practised today')).toBeInTheDocument();
  });

  it('says so when today has not been practised yet', () => {
    renderChart(<StreakStrip practiceDays={{}} today={today} />);
    expect(screen.getByText('Not practised today')).toBeInTheDocument();
    expect(screen.getByText('0 days')).toBeInTheDocument();
  });

  it('shows exactly the last seven days, oldest first, with today last', () => {
    renderChart(<StreakStrip practiceDays={practiceDays} today={today} />);
    const marks = [...screen.getByRole('img').querySelectorAll('[data-practised]')].map((el) =>
      el.getAttribute('data-practised'),
    );
    expect(marks).toEqual(['false', 'false', 'false', 'false', 'true', 'true', 'true']);
  });

  it('exposes one text alternative for the whole strip', () => {
    renderChart(<StreakStrip practiceDays={practiceDays} today={today} />);
    const label = screen.getByRole('img').getAttribute('aria-label') ?? '';
    expect(label).toContain('Chart: ');
    expect(label).toContain('3 days');
    expect(label).toContain('Practised today');
  });
});
