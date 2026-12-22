/**
 * The day chart, its table form, and the step-through readout for the "Active users" card
 * (MYK9-3351). Draws what buildSlots decided: a line at zero is a quiet slot, a shaded gap is a slot
 * with no count.
 */
import { useState } from 'react';
import {
  CartesianGrid,
  Area,
  AreaChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  isolatedSlots,
  missingSpans,
  peakSlot,
  SLOT_MS,
  type PresenceSlot,
} from '@/features/admin-system-health/presenceDay';
import { formatTime } from '@/lib/format/dates';

const HOUR = 60 * 60_000;

function countText(users: number | null): string {
  return users === null ? 'No count recorded' : `${users} signed in`;
}

function ticks([from, to]: [number, number]): number[] {
  const hours = (to - from) / HOUR;
  const step = hours > 12 ? 3 * HOUR : hours > 3 ? HOUR : HOUR / 2;
  const out: number[] = [];
  for (let t = from; t <= to; t += step) out.push(t);
  return out;
}

/** Central, the same zone the daily peaks are grouped by. */
const clockTime = (at: number | string) => formatTime(new Date(at), 'America/Chicago');

export function ActiveUsersChart({
  slots,
  bounds: [from, to],
  opensAt,
  label,
}: {
  slots: PresenceSlot[];
  bounds: [number, number];
  opensAt: number | null;
  label: string;
}) {
  // Four equal steps of a whole number, so the axis never labels 29 next to 24.
  const step = Math.max(1, Math.ceil(Math.max(0, ...slots.map(s => s.users ?? 0)) / 4));
  const alone = isolatedSlots(slots);
  return (
    <div role="img" aria-label={label} className="h-64 w-full text-[#1f6fb2] dark:text-[#6cb0ea]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={slots} margin={{ top: 20, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid vertical={false} className="opacity-40" />
          <XAxis
            dataKey="t"
            type="number"
            domain={[from, to]}
            ticks={ticks([from, to])}
            tickFormatter={(t: number) => clockTime(t).replace(':00', '')}
            fontSize={12}
          />
          <YAxis
            fontSize={12}
            domain={[0, step * 4]}
            ticks={[0, step, step * 2, step * 3, step * 4]}
          />
          {missingSpans(slots).map(([x1, x2]) => (
            <ReferenceArea
              key={x1}
              x1={x1}
              x2={Math.min(x2, to)}
              fill="currentColor"
              fillOpacity={0.12}
              className="text-muted-foreground"
            />
          ))}
          {opensAt !== null && opensAt >= from && opensAt <= to && (
            <ReferenceLine
              x={opensAt}
              strokeDasharray="4 4"
              stroke="currentColor"
              className="text-foreground"
              label={{ value: `Entries open ${clockTime(opensAt)}`, position: 'top', fontSize: 12 }}
            />
          )}
          <Tooltip
            isAnimationActive={false}
            labelFormatter={t => clockTime(Number(t))}
            formatter={value => [`${value}`, 'Signed in']}
            contentStyle={{ borderRadius: 8, color: '#181411' }}
          />
          <Area
            fill="none"
            dataKey="users"
            stroke="currentColor"
            strokeWidth={2}
            dot={({ cx, cy, payload }: { cx?: number; cy?: number; payload: PresenceSlot }) =>
              alone.has(payload.t) ? (
                <circle key={payload.t} cx={cx} cy={cy} r={3} fill="currentColor" />
              ) : (
                <g key={payload.t} />
              )
            }
            isAnimationActive={false}
            connectNulls={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Tap-friendly stepping through counts on a phone, where one 5-minute slot is about a pixel. */
export function CountStepper({ slots }: { slots: PresenceSlot[] }) {
  const [picked, setPicked] = useState<number | null>(null);
  if (slots.length === 0) return null;
  const peak = peakSlot(slots);
  const peakIndex = Math.max(
    0,
    slots.findIndex(s => s.t === peak?.t)
  );
  const found = picked === null ? -1 : slots.findIndex(s => s.t === picked);
  const index = found < 0 ? peakIndex : found;
  const slot = slots[index];
  if (!slot) return null;
  const go = (to: number) => setPicked(slots[to]?.t ?? null);
  return (
    <div className="flex items-center gap-2 sm:hidden">
      <Button
        variant="outline"
        size="icon"
        className="size-11"
        aria-label="Earlier count"
        disabled={index === 0}
        onClick={() => go(index - 1)}
      >
        <ChevronLeft aria-hidden className="size-4" />
      </Button>
      <p aria-live="polite" className="flex-1 text-center text-sm">
        <span className="block font-medium">{clockTime(slot.t)}</span>
        {countText(slot.users)}
      </p>
      <Button
        variant="outline"
        size="icon"
        className="size-11"
        aria-label="Later count"
        disabled={index === slots.length - 1}
        onClick={() => go(index + 1)}
      >
        <ChevronRight aria-hidden className="size-4" />
      </Button>
    </div>
  );
}

export function ActiveUsersTable({
  slots,
  opensAt,
}: {
  slots: PresenceSlot[];
  opensAt: number | null;
}) {
  return (
    <div className="max-h-80 overflow-y-auto" tabIndex={0} role="region" aria-label="Counts table">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="py-2">
              Time (Central)
            </th>
            <th scope="col" className="py-2 text-right">
              Signed-in accounts
            </th>
          </tr>
        </thead>
        <tbody>
          {slots.map(slot => (
            <tr key={slot.t} className="border-t border-border">
              <td className="py-1.5">
                {clockTime(slot.t)}
                {opensAt !== null && opensAt >= slot.t && opensAt < slot.t + SLOT_MS
                  ? ' (entries open)'
                  : ''}
              </td>
              <td className="py-1.5 text-right font-mono tabular-nums">
                {slot.users ?? 'No count recorded'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
