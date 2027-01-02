import React from 'react';
import type { StatusBreakdown } from '@/services/performanceStatsEngine';

export interface RateRow {
  key: string;
  label: string;
  breakdown: StatusBreakdown;
}

interface RateBarsProps {
  title: string;
  rows: RateRow[];
  /** Makes each row a button that picks it. */
  onSelect?: (label: string) => void;
  selected?: string | undefined;
}

const GRID = 'grid w-full grid-cols-[6.5rem_1fr_6rem] items-center gap-2.5 text-left';

function RateRowContent({ label, breakdown }: RateRow) {
  return (
    <>
      <span className="break-words">{label}</span>
      <span aria-hidden="true" className="h-3.5 rounded bg-muted">
        <span
          className="block h-full rounded bg-success"
          style={{ width: `${breakdown.qRate}%` }}
        />
      </span>
      <span className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
        {breakdown.qRate}% &middot; {breakdown.qualified}/{breakdown.total}
      </span>
    </>
  );
}

/** One labelled bar per row, qualifying rate out of 100%; the value is written out. */
export const RateList: React.FC<Omit<RateBarsProps, 'title'>> = ({ rows, onSelect, selected }) => (
  <ul className="text-sm">
    {rows.map(row => (
      <li key={row.key}>
        {onSelect ? (
          <button
            type="button"
            aria-pressed={selected === row.label}
            onClick={() => onSelect(row.label)}
            className={`${GRID} -mx-2 min-h-11 rounded-lg px-2 ${
              selected === row.label ? 'bg-primary/10 font-semibold' : 'hover:bg-muted/60'
            }`}
          >
            <RateRowContent {...row} />
          </button>
        ) : (
          <div className={`${GRID} min-h-8`}>
            <RateRowContent {...row} />
          </div>
        )}
      </li>
    ))}
  </ul>
);

const RateBars: React.FC<RateBarsProps> = ({ title, ...list }) => {
  if (list.rows.length === 0) return null;
  return (
    <div className="myk9-section-card">
      <h3 className="text-base font-semibold">{title}</h3>
      {list.onSelect && (
        <p className="mb-2 text-sm text-muted-foreground">Choose one to see its runs</p>
      )}
      <RateList {...list} />
    </div>
  );
};

export default RateBars;
