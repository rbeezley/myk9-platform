/**
 * The Today panel's top card (MYK9-3433, Version D). A live call is the most visually dominant
 * thing on the page; with no call, the card names the next scheduled class with its posted
 * start time, ring and running order as large tiles.
 *
 * INTENT: a call not confirmed by the server is never presented as the current one (MYK9-3365).
 * Offline, or after an unconfirmed read, the card says when it was last updated and that it may
 * be out of date, in a muted style, so it cannot be mistaken for a live call.
 *
 * @module MyEntriesPage/modules/TodayPriorityCard
 */

import { Radio } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type React from 'react';
import { formatClassTime } from '@/features/show-today/showTodayBanner.helpers';
import { formatArmbandDisplay, UNASSIGNED_ARMBAND_DISPLAY } from '@/utils/armbandUtils';
import { formatRingLabel } from '@/utils/ringLabel';
import type { TodayRun } from './myShowsToday';
import {
  AGED_CALL_ADVICE,
  CALL_KICKER,
  STALE_CALL_ADVICE,
  callFacts,
  callHeadline,
  staleCallLine,
  type LiveCallKind,
} from './todayPriority';
import type { JudgeByClassId } from './useMyShowJudges';

function armbandOf(run: TodayRun): string | null {
  const armband = formatArmbandDisplay(run.armband);
  return armband === UNASSIGNED_ARMBAND_DISPLAY ? null : armband;
}

/**
 * One schedule tile. Tiles share a row while they fit and wrap onto the next line when they do
 * not (a 320 px phone at 150% text). A time or running order never splits ("10:15 AM" stays on
 * one line); a named ring ("South Building") wraps like any word.
 */
function Tile({ label, value, keepWhole }: { label: string; value: string; keepWhole: boolean }) {
  const wrap = keepWhole ? 'whitespace-nowrap' : 'break-words';
  return (
    <div className="min-w-[6.5rem] flex-1 rounded-md bg-success/10 px-2 py-1.5">
      <dt className="text-xs font-semibold leading-tight text-muted-foreground">{label}</dt>
      <dd className={`${wrap} text-lg font-bold leading-tight text-foreground`}>{value}</dd>
    </div>
  );
}

export function LiveCallCard({
  run,
  multi,
  isCurrent,
  isOnline = false,
  onCheckAgain,
  lastUpdatedAt,
  judgeByClassId,
}: {
  run: TodayRun;
  multi: boolean;
  isCurrent: boolean;
  /** Online, an aged call offers Check again instead of waiting for a signal. */
  isOnline?: boolean;
  onCheckAgain?: (() => Promise<void> | void) | undefined;
  lastUpdatedAt: Date | null;
  judgeByClassId: JudgeByClassId;
}) {
  const kind = run.rowKind as LiveCallKind;
  const facts = callFacts(armbandOf(run), run.runOrder);
  const judge = run.classId ? judgeByClassId[run.classId] : undefined;
  // A posted schedule, never what happened: a dog can be called before it or a class run late.
  const scheduled = run.startTime ? `Scheduled start ${formatClassTime(run.startTime)}` : undefined;
  const footer = [scheduled, judge ? `Judge ${judge}` : undefined].filter(Boolean).join(' · ');
  const ring = formatRingLabel(run.ring ?? null);

  if (!isCurrent) {
    return (
      <div
        role="group"
        aria-label={staleCallLine(run, kind, lastUpdatedAt)}
        className="rounded-md border border-border bg-muted px-3 py-3 text-foreground"
      >
        <p className="break-words font-bold">{staleCallLine(run, kind, lastUpdatedAt)}</p>
        {multi && <p className="break-words font-semibold">{run.showName}</p>}
        <p className="mt-1 break-words text-lg font-bold leading-snug">
          {run.dogName} · {run.className}
        </p>
        {/* The posted ring stays readable offline: it is what an exhibitor walking to the gate needs. */}
        {ring && <p className="break-words font-semibold">{ring}</p>}
        {facts && <p className="break-words font-semibold">{facts}</p>}
        {footer && <p className="break-words text-sm">{footer}</p>}
        <p className="mt-1 break-words text-sm font-semibold">
          {isOnline ? AGED_CALL_ADVICE : STALE_CALL_ADVICE}
        </p>
        {isOnline && onCheckAgain && (
          <Button
            type="button"
            variant="outline"
            size="touch"
            className="mt-2"
            onClick={() => void onCheckAgain()}
          >
            Check again
          </Button>
        )}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={callHeadline(run, kind)}
      className="rounded-md bg-primary px-3 py-3 text-primary-foreground"
    >
      <p className="flex items-center gap-1.5 text-sm font-bold">
        <Radio size={16} aria-hidden="true" />
        {CALL_KICKER[kind]}
      </p>
      {multi && <p className="break-words text-sm font-semibold">{run.showName}</p>}
      <p className="break-words text-2xl font-bold leading-tight">{callHeadline(run, kind)}</p>
      <p className="break-words text-base font-semibold">{run.className}</p>
      {facts && <p className="break-words text-base font-bold">{facts}</p>}
      {footer && <p className="mt-1 break-words text-sm">{footer}</p>}
    </div>
  );
}

export function NextScheduledCard({
  run,
  multi,
  judgeByClassId,
  children,
}: {
  run: TodayRun;
  multi: boolean;
  judgeByClassId: JudgeByClassId;
  children?: React.ReactNode;
}) {
  const ring = formatRingLabel(run.ring ?? null);
  const armband = armbandOf(run);
  const judge = run.classId ? judgeByClassId[run.classId] : undefined;
  const footer = [armband ? `Armband ${armband}` : undefined, judge ? `Judge ${judge}` : undefined]
    .filter(Boolean)
    .join(' · ');
  const tiles: Array<[string, string]> = [];
  if (run.startTime) tiles.push(['Class starts', formatClassTime(run.startTime)]);
  // The tile's label already says Ring, so a numbered ring shows just its number.
  if (ring) tiles.push(['Ring', ring.replace(/^Ring /, '')]);
  if (run.runOrder) tiles.push(['Running order', String(run.runOrder)]);
  return (
    <div
      aria-label="Next scheduled class"
      role="group"
      className="rounded-md border border-success/30 bg-background px-3 py-3"
    >
      <p className="text-sm font-semibold text-success">Next scheduled class</p>
      {multi && <p className="break-words font-semibold text-foreground">{run.showName}</p>}
      <p className="break-words text-lg font-bold leading-snug text-foreground">
        {run.dogName} · {run.className}
      </p>
      {tiles.length > 0 && (
        <dl className="mt-2 flex flex-wrap gap-2">
          {tiles.map(([label, value]) => (
            <Tile key={label} label={label} value={value} keepWhole={label !== 'Ring'} />
          ))}
        </dl>
      )}
      {footer && <p className="mt-2 break-words text-sm text-foreground">{footer}</p>}
      {children}
    </div>
  );
}
