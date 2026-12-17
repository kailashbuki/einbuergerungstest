// jsdom has no IndexedDB, and `@/lib/db` is imported transitively by
// StreakStrip (`dayKey`); this installs an in-memory implementation on
// globalThis and must come before anything that opens the database.
import 'fake-indexeddb/auto';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import {
  LadderBar,
  LadderFigures,
  MasteryWaffle,
  ReadinessCard,
  StreakStrip,
  bestStreak,
  currentStreak,
  practisedDays,
} from './index';
import { gaugeArc, gaugeLabelTop, gaugePoint, gaugeTick } from './ReadinessCard';
import { WAFFLE_GAP, WAFFLE_MAX_CELL, waffleGrid } from './MasteryWaffle';

import { I18nProvider } from '@/i18n/useT';
import { dayKey } from '@/lib/db';
import { PASS_MARK, readinessScore, type Readiness } from '@/lib/readiness';
import type { MockResult, PracticeDays } from '@/types';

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

  function renderCard(over: Partial<Parameters<typeof ReadinessCard>[0]> = {}) {
    return renderChart(
      <ReadinessCard
        readiness={borderline}
        sessionsToReady={4}
        counts={{ mastered: 20, familiar: 20, learning: 10, new: 260 }}
        {...over}
      />,
    );
  }

  it('shows no percentage: the chance is only words in the heading', () => {
    renderCard({ readiness: { ...borderline, passChance: 0.8361 } });
    expect(screen.getByRole('region', { name: /pass|ready|either way/i }).textContent).not.toMatch(/%|84/);
  });

  it('gives the score in whole questions inside the gauge, never rounded up onto the pass mark', () => {
    const { unmount } = renderCard({ readiness: { ...borderline, score: 16.6, band: 'notReady' } });
    expect(screen.getByTestId('readiness-expected')).toHaveTextContent(/^16\s*of 33 right$/);
    expect(screen.getByTestId('readiness-gauge')).toContainElement(screen.getByTestId('readiness-expected'));
    // The pass mark labels its tick, as one phrase.
    expect(screen.getByTestId('readiness-needed')).toHaveTextContent(/^17 needed$/);
    expect(screen.getByTestId('readiness-needed')).toHaveClass('whitespace-nowrap');
    expect(screen.queryByText(/16\.6/)).toBeNull();
    unmount();
    renderCard({ readiness: { ...borderline, score: 30.6, band: 'solid' } });
    expect(screen.getByTestId('readiness-expected')).toHaveTextContent(/^31\s*of 33 right$/);
  });

  it('fills the gauge from 0 to the expected score, tints the pass zone, ticks the mark, green only when ready', () => {
    const { unmount } = renderCard({ readiness: { ...borderline, score: 16.6, band: 'notReady', passChance: 0.5 } });
    expect(screen.getByTestId('readiness-gauge')).toHaveAttribute('aria-hidden', 'true');
    // 16 whole questions of 33, never rounded onto the mark.
    expect(screen.getByTestId('readiness-fill')).toHaveAttribute('d', gaugeArc(0, 16, 33));
    expect(screen.getByTestId('readiness-fill')).toHaveClass('stroke-accent');
    expect(screen.getByTestId('readiness-zone')).toHaveAttribute('d', gaugeArc(17, 33, 33));
    const tick = screen.getByTestId('readiness-tick');
    const at = gaugePoint(17, 33);
    // The tick crosses the arc at the mark: its two ends lie either side of that point, on the same ray.
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((k) => Number(tick.getAttribute(k)));
    expect((x1! + x2!) / 2).toBeCloseTo(at.x, 0);
    expect((y1! + y2!) / 2).toBeCloseTo(at.y, 0);
    expect(screen.getByTestId('readiness-gauge')).toHaveTextContent(/0/);
    expect(screen.getByTestId('readiness-gauge')).toHaveTextContent(/33$/);
    unmount();
    const ready = renderCard({ readiness: { ...borderline, score: 31, band: 'ready', passChance: 0.99 } });
    expect(screen.getByTestId('readiness-fill')).toHaveClass('stroke-correct');
    expect(screen.getByTestId('readiness-fill')).toHaveAttribute('d', gaugeArc(0, 31, 33));
    ready.unmount();
    // Nothing expected right: no fill at all (a round cap would draw a dot).
    renderCard({ readiness: { ...borderline, score: 0.2, band: 'notReady', passChance: 0 } });
    expect(screen.queryByTestId('readiness-fill')).toBeNull();
  });

  it('leaves no band above the arc: the tick reaches the top, and the mark is labelled inside the arc under it', () => {
    renderCard();
    const tick = gaugeTick(17, 33);
    const [outerY, innerY] = [Number(tick.y2), Number(tick.y1)];
    // The tick's outer end (plus its 1.25 round cap) sits just inside the gauge's top edge.
    expect(outerY).toBeGreaterThanOrEqual(1.25);
    expect(outerY).toBeLessThanOrEqual(3);
    // "17 needed" starts just under the tick's inner end, above the score, inside the gauge.
    const inner = screen.getByTestId('readiness-inner');
    expect(Number.parseFloat(inner.style.top)).toBe(gaugeLabelTop(17, 33));
    expect(gaugeLabelTop(17, 33)).toBeGreaterThan(innerY);
    expect(gaugeLabelTop(17, 33)).toBeLessThan(innerY + 6);
    expect(inner.firstElementChild).toBe(screen.getByTestId('readiness-needed'));
    expect(inner).toContainElement(screen.getByTestId('readiness-expected'));
    expect(screen.getByTestId('readiness-gauge')).toContainElement(inner);
    // The gauge box is the arc plus one line for 0 and 33: no slack above or below.
    const svgHeight = Number(screen.getByTestId('readiness-gauge').querySelector('svg')!.getAttribute('height'));
    expect(Number.parseFloat(screen.getByTestId('readiness-gauge').style.height)).toBe(svgHeight + 12);
  });

  it('puts 0 at the left end and 33 at the right end of the arc', () => {
    expect(gaugePoint(0, 33).x).toBeLessThan(gaugePoint(33, 33).x);
    expect(gaugePoint(0, 33).y).toBeCloseTo(gaugePoint(33, 33).y, 5);
    // Halfway is the top.
    expect(gaugePoint(16.5, 33).y).toBeLessThan(gaugePoint(0, 33).y);
    expect(gaugePoint(-5, 33)).toEqual(gaugePoint(0, 33));
    expect(gaugePoint(40, 33)).toEqual(gaugePoint(33, 33));
  });

  it('heads the squares with how many have been seen, and puts the sessions to go under the verdict', () => {
    const { unmount } = renderCard();
    expect(screen.getByTestId('readiness-seen')).toHaveTextContent(/^50 of 310 seen$/);
    expect(screen.getByTestId('readiness-to-ready')).toHaveTextContent(/^About 4 sessions to go$/);
    expect(screen.getByTestId('readiness-left')).toContainElement(screen.getByTestId('readiness-to-ready'));
    unmount();
    renderCard({
      readiness: { ...borderline, score: 31, band: 'ready', passChance: 0.99 },
      counts: { mastered: 258, familiar: 52, learning: 0, new: 0 },
    });
    expect(screen.getByTestId('readiness-seen')).toHaveTextContent(/^310 of 310 seen$/);
  });

  it('shows the verdict short, and gives assistive tech the whole sentence', () => {
    renderCard({ readiness: { ...borderline, score: 31, band: 'ready', passChance: 0.99 }, sessionsToReady: null });
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(/^Would you pass today\?$/);
    const h2 = screen.getByRole('heading', { level: 3, name: 'Very likely to pass' });
    expect(h2.querySelector('[aria-hidden="true"]')).toHaveTextContent(/^Very likely$/);
    expect(h2.querySelector('.sr-only')).toHaveTextContent(/^Very likely to pass$/);
  });

  it('has no last-mock row: the mock history further down lists it', () => {
    renderCard();
    expect(screen.queryByTestId('readiness-last-mock')).toBeNull();
    expect(screen.getByRole('region', { name: /pass|ready|either way/i }).textContent).not.toMatch(/Last mock/);
  });

  it('says nothing more than the heading once ready: no "You are ready now", no sessions line', () => {
    renderCard({ readiness: { ...borderline, score: 31, band: 'ready', passChance: 0.99 }, sessionsToReady: null });
    expect(screen.getByRole('region', { name: 'Would you pass today? Very likely to pass' })).toBeInTheDocument();
    expect(screen.queryByTestId('readiness-to-ready')).toBeNull();
    expect(screen.queryByText(/ready now/)).toBeNull();
  });

  it('states the sessions to go', () => {
    renderCard();
    expect(screen.getByText('About 4 sessions to go')).toBeInTheDocument();
  });

  it('does not claim "ready" when the estimate is missing below the ready bands', () => {
    renderCard({ sessionsToReady: null });
    expect(screen.queryByText('You are ready now.')).toBeNull();
    expect(screen.getByText('Not enough data yet')).toBeInTheDocument();
  });

  it('gives assistive tech the verdict and the score in one sentence', () => {
    renderCard({ readiness: { ...borderline, passChance: 0.6234 } });
    expect(screen.queryByRole('progressbar')).toBeNull();
    const [description] = chartDescriptions();
    expect(description).toBe(`Chart: Could go either way. About 19 of 33 right · ${PASS_MARK} needed.`);
  });
});

/* ───────────────────────────── MasteryWaffle ───────────────────────────── */

describe('MasteryWaffle', () => {
  const counts = { mastered: 93, familiar: 62, learning: 65, new: 90 };

  it('draws one square per question, strongest step first, not tried last', () => {
    renderChart(<MasteryWaffle counts={counts} />);
    const steps = [...screen.getByTestId('waffle').querySelectorAll('rect')].map((r) => r.dataset['step']);
    expect(steps).toHaveLength(310);
    expect(steps.slice(0, 93).every((s) => s === 'mastered')).toBe(true);
    expect(steps.slice(93, 155).every((s) => s === 'familiar')).toBe(true);
    expect(steps.slice(155, 220).every((s) => s === 'learning')).toBe(true);
    expect(steps.slice(220).every((s) => s === 'new')).toBe(true);
    expect(screen.getByTestId('waffle')).toHaveAttribute('aria-hidden', 'true');
  });

  it('is headed by the seen count, the only link, to Learn', () => {
    renderChart(<MasteryWaffle counts={counts} />);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/worlds');
    expect(links[0]).toHaveAccessibleName('220 of 310 seen');
    expect(screen.getByRole('region', { name: '220 of 310 seen' })).toBeInTheDocument();
  });

  it('keys every step with its count in words, and what it means for a screen reader', () => {
    const { container } = renderChart(<MasteryWaffle counts={counts} />);
    const text = [...container.querySelectorAll<HTMLElement>('li[data-step]')].map((li) => li.textContent);
    expect(text[0]).toMatch(/^93 mastered:/);
    expect(text[1]).toMatch(/^62 right once:/);
    expect(text[2]).toMatch(/^65 missed:/);
    expect(text[3]).toMatch(/^90 not tried:/);
    expect(screen.getByText(/Right twice in a row without hints/)).toHaveClass('sr-only');
  });
});

describe('waffleGrid', () => {
  const height = (g: { rows: number; cell: number }) => g.rows * g.cell + (g.rows - 1) * WAFFLE_GAP;
  const width = (g: { cols: number; cell: number }) => g.cols * g.cell + (g.cols - 1) * WAFFLE_GAP;

  it('fills the box as tall as it can without spilling over either edge', () => {
    for (const [w, h] of [
      [162, 76],
      [162, 92],
      [240, 60],
      [150, 48],
    ] as const) {
      const g = waffleGrid(w, h, 310);
      expect(g.cols * g.rows).toBeGreaterThanOrEqual(310);
      expect(width(g)).toBeLessThanOrEqual(w + 0.01);
      expect(height(g)).toBeLessThanOrEqual(h + 0.01);
      // One column fewer would make the squares bigger but spill out of the box.
      const fewer = waffleGrid(w, Infinity, 310);
      expect(g.cell).toBeLessThanOrEqual(fewer.cell);
      const bigger = (w - (g.cols - 2) * WAFFLE_GAP) / (g.cols - 1);
      const rows = Math.ceil(310 / (g.cols - 1));
      expect(rows * bigger + (rows - 1) * WAFFLE_GAP).toBeGreaterThan(h);
    }
  });

  it('never grows a square past the cap, however tall the box', () => {
    expect(waffleGrid(162, 10_000, 310).cell).toBe(WAFFLE_MAX_CELL);
  });

  it('only shrinks the squares in a box too flat for any fit', () => {
    const g = waffleGrid(162, 2, 310);
    expect(g.cell).toBeLessThan(2.5);
  });
});

describe('LadderBar and LadderFigures', () => {
  it('writes one count per step, each a plain number with no percentage', () => {
    renderChart(<LadderFigures counts={{ mastered: 12, familiar: 7, learning: 1, new: 4 }} />);
    expect(screen.getByTestId('ladder-figures').textContent).toBe('12 mastered7 right once1 missed4 not tried');
    expect(screen.getByTestId('ladder-figures').textContent).not.toContain('%');
  });

  it('puts the tick where it is told to, clamped to the bar', () => {
    const { rerender } = renderChart(
      <LadderBar counts={{ mastered: 1, familiar: 0, learning: 0, new: 1 }} tick={0.7} />,
    );
    expect(screen.getByTestId('ladder-tick').style.insetInlineStart).toBe('70%');
    rerender(
      <I18nProvider initialLocale="en">
        <MemoryRouter>
          <LadderBar counts={{ mastered: 1, familiar: 0, learning: 0, new: 1 }} tick={1.4} />
        </MemoryRouter>
      </I18nProvider>,
    );
    expect(screen.getByTestId('ladder-tick').style.insetInlineStart).toBe('100%');
  });

  it('draws missed with the hatch, so it never relies on colour alone', () => {
    const { container } = renderChart(<LadderBar counts={{ mastered: 0, familiar: 0, learning: 3, new: 1 }} />);
    expect(container.querySelector('[data-step="learning"]')?.className).toContain('ladder-missed');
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

  it('counts a day with only a mock exam as practised, and leaves the stored days alone', () => {
    const stored = daysAgo(0, 2);
    const copy = { ...stored };
    const mock = { finishedAt: today - day } as MockResult;
    const shown = practisedDays(stored, [mock]);
    // The mock fills the gap yesterday, so the run is unbroken.
    expect(currentStreak(shown, today)).toBe(3);
    expect(currentStreak(stored, today)).toBe(1);
    expect(stored).toEqual(copy);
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

  it('states the streak and the best run in words, on one row', () => {
    renderChart(<StreakStrip practiceDays={practiceDays} today={today} />);
    expect(screen.getByText('3 days')).toBeInTheDocument();
    expect(screen.getByText('Best: 4 days')).toBeInTheDocument();
  });

  it('says in the summary when today has not been practised yet, and rings today', () => {
    renderChart(<StreakStrip practiceDays={{}} today={today} />);
    expect(screen.getByText('0 days')).toBeInTheDocument();
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Not practised today');
    const marks = [...screen.getByRole('img').querySelectorAll<HTMLElement>('[data-practised]')];
    expect(marks.map((el) => el.dataset['today'] ?? null)).toEqual([null, null, null, null, null, null, 'true']);
    expect(marks[6]!.className).toContain('ring-2');
    expect(marks[5]!.className).not.toContain('ring-2');
  });

  it('shows exactly the last seven days, oldest first, with today last', () => {
    renderChart(<StreakStrip practiceDays={practiceDays} today={today} />);
    const marks = [...screen.getByRole('img').querySelectorAll('[data-practised]')].map((el) =>
      el.getAttribute('data-practised'),
    );
    expect(marks).toEqual(['false', 'false', 'false', 'false', 'true', 'true', 'true']);
  });

  it('dots the days a mock exam was taken, within the week only, and counts them in the summary', () => {
    const mock = (at: number) => ({ id: String(at), finishedAt: at }) as unknown as MockResult;
    renderChart(
      <StreakStrip
        practiceDays={practiceDays}
        today={today}
        mocks={[mock(today), mock(today - 3 * day), mock(today - 20 * day)]}
      />,
    );
    const dots = [...screen.getByRole('img').querySelectorAll('li')].map(
      (li) => li.querySelector('[data-mock]') !== null,
    );
    expect(dots).toEqual([false, false, false, true, false, false, true]);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Mock exam on 2 of these days');
  });

  it('says nothing about mocks in the summary when none fall in the week', () => {
    renderChart(<StreakStrip practiceDays={practiceDays} today={today} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).not.toContain('Mock exam');
    expect(screen.getByRole('img').querySelectorAll('[data-mock]')).toHaveLength(0);
  });

  it('exposes one text alternative for the whole strip', () => {
    renderChart(<StreakStrip practiceDays={practiceDays} today={today} />);
    const label = screen.getByRole('img').getAttribute('aria-label') ?? '';
    expect(label).toContain('Chart: ');
    expect(label).toContain('3 days');
    expect(label).toContain('Practised today');
  });
});
