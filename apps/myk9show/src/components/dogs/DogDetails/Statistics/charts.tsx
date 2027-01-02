import React from 'react';
import {
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  AreaChart,
  Area,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
} from 'recharts';
import type {
  StatusBreakdown,
  ElementStats,
  JudgeStats,
  TimelinePoint,
} from '@/services/performanceStatsEngine';
import { formatDateShortMonth } from '@/utils/dateFormat';

// Recharts v3 uses readonly arrays in tooltip props, causing strict TS errors.
const Tooltip = RechartsTooltip as React.ComponentType<
  React.ComponentProps<typeof RechartsTooltip>
>;

// ========================================
// COLORS (matching myK9Q palette)
// ========================================

const STATUS_COLORS: Record<string, string> = {
  Qualified: '#10b981',
  NQ: '#ef4444',
  Absent: '#8b5cf6',
  Excused: '#fbbf24',
  Withdrawn: '#6b7280',
  DQ: '#b91c1c',
};

// ========================================
// CUSTOM TOOLTIPS
// ========================================

interface TooltipPayload<T> {
  active?: boolean;
  payload?: readonly { payload?: T }[];
}

const tooltipStyle: React.CSSProperties = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '8px',
  padding: '8px 12px',
  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.1)',
};

// ========================================
// RESULTS DISTRIBUTION PIE CHART
// ========================================

interface ResultsDistributionChartProps {
  overall: StatusBreakdown;
}

interface PieEntry {
  name: string;
  value: number;
  percentage: number;
  color: string;
}

export const ResultsDistributionChart: React.FC<ResultsDistributionChartProps> = ({ overall }) => {
  const entries: PieEntry[] = [
    { name: 'Qualified', value: overall.qualified, percentage: 0, color: STATUS_COLORS.Qualified },
    { name: 'NQ', value: overall.nq, percentage: 0, color: STATUS_COLORS.NQ },
    { name: 'Absent', value: overall.absent, percentage: 0, color: STATUS_COLORS.Absent },
    { name: 'Excused', value: overall.excused, percentage: 0, color: STATUS_COLORS.Excused },
    { name: 'Withdrawn', value: overall.withdrawn, percentage: 0, color: STATUS_COLORS.Withdrawn },
    { name: 'DQ', value: overall.disqualified, percentage: 0, color: STATUS_COLORS.DQ },
  ].filter(e => e.value > 0);

  const total = entries.reduce((s, e) => s + e.value, 0);
  for (const e of entries) {
    e.percentage = total > 0 ? (e.value / total) * 100 : 0;
  }

  return (
    <div className="border rounded-xl p-4">
      <h3 className="text-sm font-semibold mb-3">Results Distribution</h3>
      <div className="relative">
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-2xl font-bold tabular-nums">
          {overall.qRate}%
        </span>
        <ResponsiveContainer width="100%" height={220}>
          <PieChart>
            <Pie data={entries} cx="50%" cy="50%" innerRadius={50} outerRadius={90} dataKey="value">
              {entries.map(entry => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }: TooltipPayload<PieEntry>) => {
                const d = payload?.[0]?.payload;
                if (!active || !d) return null;
                return (
                  <div style={tooltipStyle}>
                    <p className="font-semibold text-foreground text-sm">{d.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {d.value} ({d.percentage.toFixed(1)}%)
                    </p>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {entries.map(e => (
          <li key={e.name} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: e.color }}
            />
            {e.name === 'DQ' ? 'Disqualified (DQ)' : e.name}: {e.value}
          </li>
        ))}
      </ul>
    </div>
  );
};

// ========================================
// QUALIFIED-RATE BARS (by element, by judge)
// ========================================

interface RateRow {
  key: string;
  label: string;
  breakdown: StatusBreakdown;
}

const AXIS_TICKS = ['0', '25', '50', '75', '100%'];

/** One labelled bar per row on a shared 0 to 100% scale; the value is written out. */
const RateBars: React.FC<{ title: string; rows: RateRow[] }> = ({ title, rows }) => {
  if (rows.length === 0) return null;
  const grid = 'grid grid-cols-[6.5rem_1fr_5.5rem] items-center gap-2.5';

  return (
    <div className="border rounded-xl p-4">
      <h3 className="text-sm font-semibold mb-3">{title}</h3>
      <ul className="space-y-3 text-sm">
        {rows.map(({ key, label, breakdown }) => (
          <li key={key} className={grid}>
            <span className="break-words">{label}</span>
            <span aria-hidden="true" className="h-3.5 rounded bg-muted">
              <span
                className="block h-full rounded"
                style={{ width: `${breakdown.qRate}%`, backgroundColor: STATUS_COLORS.Qualified }}
              />
            </span>
            <span className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
              {breakdown.qRate}% &middot; {breakdown.qualified}/{breakdown.total}
            </span>
          </li>
        ))}
      </ul>
      <div aria-hidden="true" className={`${grid} mt-2 text-xs text-muted-foreground`}>
        <span />
        <span className="flex justify-between">
          {AXIS_TICKS.map(tick => (
            <span key={tick}>{tick}</span>
          ))}
        </span>
      </div>
    </div>
  );
};

export const ElementBreakdownChart: React.FC<{ byElement: ElementStats[] }> = ({ byElement }) => (
  <RateBars
    title="Qualified by element"
    rows={byElement.map(e => ({ key: e.element, label: e.element, breakdown: e.breakdown }))}
  />
);

export const JudgePerformanceChart: React.FC<{ byJudge: JudgeStats[] }> = ({ byJudge }) => (
  <RateBars
    title="Qualified by judge"
    rows={byJudge.slice(0, 10).map(j => {
      const label = j.namesake > 1 ? `${j.judge} (${j.namesake})` : j.judge;
      return { key: label, label, breakdown: j.breakdown };
    })}
  />
);

// ========================================
// PROGRESS TIMELINE AREA CHART
// ========================================

interface ProgressTimelineChartProps {
  timeline: TimelinePoint[];
}

export const ProgressTimelineChart: React.FC<ProgressTimelineChartProps> = ({ timeline }) => {
  if (timeline.length < 2) return null;

  return (
    <div className="border rounded-xl p-4">
      <h3 className="text-sm font-semibold mb-3">Cumulative Qualifying Legs</h3>
      <ResponsiveContainer width="100%" height={250}>
        <AreaChart data={timeline} margin={{ left: 10, right: 10 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis dataKey="date" tickFormatter={formatDateShortMonth} tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip
            content={({ active, payload }: TooltipPayload<TimelinePoint>) => {
              const d = payload?.[0]?.payload;
              if (!active || !d) return null;
              return (
                <div style={tooltipStyle}>
                  <p className="text-xs text-muted-foreground">{formatDateShortMonth(d.date)}</p>
                  <p className="font-semibold text-foreground text-sm">
                    {d.cumulativeQLegs} qualifying legs
                  </p>
                </div>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="cumulativeQLegs"
            stroke="#10b981"
            fill="#10b981"
            fillOpacity={0.15}
            strokeWidth={2}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};
