// The mock-exam trend chart, split out of the Dashboard so Recharts — most of
// that screen's JavaScript — only downloads for someone with attempts to plot.

import type { ReactNode } from 'react';
import { Dot, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TooltipContentProps } from 'recharts';
import { useT } from '@/i18n/useT';
import { OUT_OF, PASS_MARK } from '@/lib/readiness';

export interface MockPoint {
  readonly attempt: number;
  readonly correct: number;
  readonly dateLabel: string;
}

function MockChartTooltip({
  active,
  label,
  points,
}: {
  readonly active: boolean;
  readonly label: string | number | undefined;
  readonly points: readonly MockPoint[];
}) {
  const { t, formatNumber } = useT();
  if (!active) return null;
  const point = points.find((p) => p.attempt === Number(label));
  if (point === undefined) return null;
  return (
    <div className="rounded-lg border border-line bg-surface-raised px-2 py-1 text-xs">
      <p className="font-medium text-fg">{point.dateLabel}</p>
      <p className="tabular-nums text-fg-muted">
        {t('common.of', { current: formatNumber(point.correct), total: formatNumber(OUT_OF) })}
      </p>
    </div>
  );
}

/**
 * Score per attempt, with the pass mark as a reference line. The written
 * description for screen readers lives with the caller (`MockTrend` in
 * Dashboard.tsx), so it never waits for this chunk.
 *
 * RTL: Recharts renders SVG, which does not mirror. The x-axis is attempt
 * *number* and stays in ascending left-to-right order in every locale — the
 * universal convention for a plotted series. The attempt list below it is the
 * table view and does mirror, so no value is only reachable from the SVG.
 */
export default function MockTrendChart({
  points,
  height,
}: {
  readonly points: readonly MockPoint[];
  readonly height: number;
}): ReactNode {
  const { formatNumber } = useT();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={[...points]} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
        <XAxis
          dataKey="attempt"
          stroke="currentColor"
          tickLine={false}
          tick={{ fill: 'currentColor', fontSize: 11 }}
          tickFormatter={(value: number) => formatNumber(value)}
        />
        <YAxis
          domain={[0, OUT_OF]}
          ticks={[0, PASS_MARK, OUT_OF]}
          width={30}
          stroke="currentColor"
          tickLine={false}
          tick={{ fill: 'currentColor', fontSize: 11 }}
          tickFormatter={(value: number) => formatNumber(value)}
        />
        {/* Solid ink hairline, never dashed: this is the one number that decides pass/fail. */}
        <ReferenceLine y={PASS_MARK} className="text-fg" stroke="currentColor" strokeWidth={1.5} />
        <Tooltip
          content={(props: TooltipContentProps) => (
            <MockChartTooltip active={props.active} label={props.label} points={points} />
          )}
        />
        <Line
          type="linear"
          dataKey="correct"
          className="text-accent"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          isAnimationActive={false}
          activeDot={<Dot r={6} className="fill-accent stroke-surface-raised" strokeWidth={2} />}
          dot={<Dot r={3.5} className="fill-accent stroke-surface-raised" strokeWidth={2} />}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
