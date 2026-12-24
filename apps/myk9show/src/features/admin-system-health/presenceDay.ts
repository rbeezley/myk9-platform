/**
 * Turns one day of 5-minute active-user counts (MYK9-3351) into the chart's slots.
 *
 * INTENT: "nobody was there" and "no count was recorded" never look the same once the sampler stores
 * zeros. A counted slot has a number; an uncounted slot after that date has none and draws as a gap.
 * Before that date the sampler wrote nothing for a quiet slot, so those read as zero and the card says
 * the two cannot be told apart. Slots that have not happened yet are left out.
 */
export const SLOT_MS = 5 * 60_000;
/** How long after a slot ends before its missing count is called missing. */
const LATE_MS = 5 * 60_000;

export interface PresenceDayData {
  day: string;
  today: string;
  day_start: string;
  day_end: string;
  first_recorded_at: string | null;
  zeros_recorded_since: string | null;
  last_count_at: string | null;
  entry_opens_at: string | null;
  /** null or absent on a day from before signed-out devices were counted. */
  signed_out_since?: string | null;
  points: { at: string; users: number; signed_out?: number | null }[];
  /** Every show with a count still kept, latest activity first. */
  shows: { show_id: string; name: string }[];
}

export interface PresenceSlot {
  /** Count time, or the slot start when there is none. */
  t: number;
  /** null when no count was recorded. */
  users: number | null;
  /** Signed-out devices; null when they were not counted, which is never zero. */
  signedOut: number | null;
}

export type PresenceLine = 'users' | 'signedOut';

export type PresenceRange = 'full' | 'recent' | 'opening';

export function buildSlots(data: PresenceDayData, nowMs: number): PresenceSlot[] {
  const start = Date.parse(data.day_start);
  const end = Date.parse(data.day_end);
  const firstRecorded = data.first_recorded_at ? Date.parse(data.first_recorded_at) : null;
  const zerosSince = data.zeros_recorded_since ? Date.parse(data.zeros_recorded_since) : null;

  const counted = new Map<number, PresenceSlot>();
  for (const point of data.points) {
    const t = Date.parse(point.at);
    counted.set(Math.floor((t - start) / SLOT_MS), {
      t,
      users: point.users,
      signedOut: point.signed_out ?? null,
    });
  }

  // The wait for a late count applies only after the newest one: an earlier hole is already missed.
  const newest = Math.max(-1, ...counted.keys());

  const slots: PresenceSlot[] = [];
  // A day with a daylight-saving change has 23 or 25 hours, so the count comes from its ends.
  for (let i = 0; i < Math.round((end - start) / SLOT_MS); i += 1) {
    const t = start + i * SLOT_MS;
    const found = counted.get(i);
    if (found) {
      slots.push(found);
    } else if (i < newest || t + SLOT_MS + LATE_MS <= nowMs) {
      const collecting = firstRecorded !== null && t + SLOT_MS > firstRecorded;
      const beforeZeros = zerosSince === null || t < zerosSince;
      slots.push({ t, users: collecting && beforeZeros ? 0 : null, signedOut: null });
    }
  }
  return slots;
}

/** The Central hour at which a signed-out device takes a new id (see signedOutDevice.ts). */
export const ID_CHANGE_HOUR = 3;

const CENTRAL_CLOCK = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function centralHourMinute(at: number): { hour: number; minute: number } {
  const [hour = 0, minute = 0] = CENTRAL_CLOCK.format(at).split(':').map(Number);
  return { hour, minute };
}

/** For 5 minutes after the id change, the old and new ids of one device are both counted. */
function countsIdsTwice(t: number): boolean {
  const { hour, minute } = centralHourMinute(t);
  return hour === ID_CHANGE_HOUR && minute < SLOT_MS / 60_000;
}

/**
 * The highest count, at the first time it was reached. null when nothing was counted. The signed-out
 * peak skips the counts that hold both ids; the line and table still show them.
 */
export function peakSlot(
  slots: PresenceSlot[],
  line: PresenceLine = 'users'
): { t: number; users: number } | null {
  let best: { t: number; users: number } | null = null;
  for (const slot of slots) {
    const count = slot[line];
    if (count === null || (line === 'signedOut' && countsIdsTwice(slot.t))) continue;
    if (best === null || count > best.users) best = { t: slot.t, users: count };
  }
  return best;
}

/** Counts with no counted neighbour: a line draws nothing for them, so they need a dot. */
export function isolatedSlots(slots: PresenceSlot[], line: PresenceLine = 'users'): Set<number> {
  const alone = slots.filter(
    (slot, i) =>
      slot[line] !== null &&
      (slots[i - 1]?.[line] ?? null) === null &&
      (slots[i + 1]?.[line] ?? null) === null
  );
  return new Set(alone.map(slot => slot.t));
}

/** False for a stretch from before signed-out devices were counted. */
export function hasSignedOut(slots: PresenceSlot[]): boolean {
  return slots.some(s => s.signedOut !== null);
}

/** Runs of uncounted slots, as [from, to] times for shading. */
export function missingSpans(slots: PresenceSlot[]): [number, number][] {
  const spans: [number, number][] = [];
  for (const slot of slots) {
    if (slot.users !== null) continue;
    const last = spans[spans.length - 1];
    if (last && slot.t <= last[1]) last[1] = slot.t + SLOT_MS;
    else spans.push([slot.t, slot.t + SLOT_MS]);
  }
  return spans;
}

/** The time window a range button shows. */
export function rangeWindow(
  data: PresenceDayData,
  range: PresenceRange,
  nowMs: number
): [number, number] {
  const start = Date.parse(data.day_start);
  const end = Date.parse(data.day_end);
  const HOUR = 60 * 60_000;
  if (range === 'recent')
    return [Math.max(start, Math.min(nowMs, end) - 2 * HOUR), Math.min(nowMs, end)];
  if (range === 'opening' && data.entry_opens_at) {
    const opens = Date.parse(data.entry_opens_at);
    return [Math.max(start, opens - HOUR), Math.min(end, opens + HOUR)];
  }
  return [start, end];
}

export function opensDuringDay(data: PresenceDayData): boolean {
  if (!data.entry_opens_at) return false;
  const opens = Date.parse(data.entry_opens_at);
  return opens >= Date.parse(data.day_start) && opens < Date.parse(data.day_end);
}

/** Moves a YYYY-MM-DD day by whole days (pure calendar arithmetic, no time zone). */
export function shiftDay(day: string, by: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + by);
  return at.toISOString().slice(0, 10);
}
