export interface JudgeClass {
  id: string;
  showId: string;
  trialId: string;
  classId: string;
  name: string;
  element: string;
  level: string;
  /** Trial date as a local-calendar ISO string (yyyy-mm-dd), used to bucket today vs upcoming. */
  trialDate: string;
  /** IANA timezone of the trial; "today" is computed in this zone, not the device's. */
  trialTimezone: string;
  /** Show name for the card's identity line; absent when the shows replica has no row. */
  showName?: string;
  /** Trial label as the at-show class header words it (name, else number); absent when the trial row is not replicated. */
  trialLabel?: string;
  scheduledTime: Date;
  /** False when classes.start_time is empty: scheduledTime is then a midnight placeholder for sorting only and must not be shown. */
  hasStartTime?: boolean;
  /** True when scheduledTime is the announced expected start, not the scheduled time (MYK9-3601). */
  isExpectedStart?: boolean;
  /** Rings are not modeled on classes yet; null hides the ring label. */
  /** MYK9-3294: the class's posted ring (`classes.ring`), shown through formatRingLabel. */
  ringNumber: number | string | null;
  totalEntries: number;
  checkedInEntries: number;
  completedEntries: number;
  /** False when the entry replica is cold or unavailable; snapshot counts must not be shown as facts. */
  entryCountsAvailable?: boolean;
  status: 'pending' | 'in-progress' | 'completed';
}

export interface JudgeAssignmentBuckets {
  today: JudgeClass[];
  upcoming: JudgeClass[];
  completed: JudgeClass[];
}

/** Local-calendar date (yyyy-mm-dd) — trials.date is the show's local date, so UTC slicing would mis-bucket evening trials. */
export function localIsoDate(epochMs: number): string {
  const d = new Date(epochMs);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/**
 * Current calendar date (yyyy-mm-dd) in a given IANA timezone. Near midnight a
 * judge whose device is in a different zone from the show would otherwise see
 * today's class bucketed as Upcoming. Falls back to device-local on bad input.
 */
export function currentDateInTimeZone(epochMs: number, timeZone: string): string {
  try {
    // en-CA renders ISO-style yyyy-mm-dd.
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(epochMs);
  } catch {
    return localIsoDate(epochMs);
  }
}

/**
 * Offset (ms) of `timeZone` from UTC at a given instant — negative west of UTC.
 * Computed by reading the instant's wall clock in the zone and treating it as
 * UTC, then differencing against the instant.
 */
function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(instant);
  const f: Record<string, number> = {};
  for (const p of parts) if (p.type !== 'literal') f[p.type] = Number(p.value);
  // Some ICU builds render midnight as hour 24; normalize to 0.
  const wallAsUtc = Date.UTC(f.year, f.month - 1, f.day, f.hour % 24, f.minute, f.second);
  return wallAsUtc - instant.getTime();
}

/**
 * Convert a wall-clock date + time in `timeZone` to its absolute instant. A
 * class scheduled "09:00 in America/Chicago" must resolve to the same moment
 * regardless of the viewing device's zone, so countdowns and sorting are
 * correct. Approximate only within a DST transition hour; fine for scheduling.
 */
export function zonedWallTimeToInstant(dateStr: string, timeStr: string, timeZone: string): Date {
  const wallAsUtc = new Date(`${dateStr}T${timeStr}Z`).getTime();
  if (Number.isNaN(wallAsUtc)) return new Date(`${dateStr}T${timeStr}`);
  try {
    const offset = timeZoneOffsetMs(new Date(wallAsUtc), timeZone);
    return new Date(wallAsUtc - offset);
  } catch {
    return new Date(`${dateStr}T${timeStr}`);
  }
}

export function splitJudgeAssignments(
  assignments: JudgeClass[],
  nowMs: number
): JudgeAssignmentBuckets {
  // Bucket each class against "today" in its OWN trial timezone, since a judge
  // can hold assignments across shows in different zones.
  const todayFor = (c: JudgeClass) => currentDateInTimeZone(nowMs, c.trialTimezone);
  return {
    today: assignments.filter(c => c.trialDate === todayFor(c)),
    upcoming: assignments.filter(c => c.trialDate > todayFor(c)),
    // Past non-completed classes land here too, so unfinished work from an
    // earlier show day stays reachable instead of vanishing from every tab.
    completed: assignments.filter(c => c.status === 'completed' || c.trialDate < todayFor(c)),
  };
}

export interface JudgeDashboardStats {
  completedCount: number;
  totalEntries: number | null;
  judgedEntries: number | null;
  completionRate: number | null;
  entryCountsStatus: 'complete' | 'partial' | 'unavailable';
  entryCountsAvailableAssignments: number;
  entryCountsAssignmentCount: number;
  /** The next timed class; unset while one is in progress, and for classes with no start time. */
  nextClass: JudgeClass | undefined;
  minutesUntilNext: number | null;
  /** The show the Ringside shortcut opens; null when there is none or it could be either. */
  ringsideShowId: string | null;
}

export function deriveJudgeDashboardStats(
  assignments: JudgeClass[],
  now: number
): JudgeDashboardStats {
  const completedCount = assignments.filter(c => c.status === 'completed').length;
  const availableAssignments = assignments.filter(c => c.entryCountsAvailable !== false);
  const unavailableAssignments = assignments.length - availableAssignments.length;
  const entryCountsStatus =
    unavailableAssignments === 0
      ? 'complete'
      : availableAssignments.length > 0
        ? 'partial'
        : 'unavailable';
  const totalEntries =
    entryCountsStatus === 'unavailable'
      ? null
      : availableAssignments.reduce((sum, c) => sum + c.totalEntries, 0);
  const judgedEntries =
    entryCountsStatus === 'unavailable'
      ? null
      : availableAssignments.reduce((sum, c) => sum + c.completedEntries, 0);
  const completionRate =
    totalEntries !== null && totalEntries > 0 && judgedEntries !== null
      ? Math.round((judgedEntries / totalEntries) * 100)
      : null;
  // MYK9-3596: an untimed class's scheduledTime is a midnight sort placeholder, so it
  // never counts as next and never gets a countdown.
  const open = assignments
    .filter(c => c.status !== 'completed')
    .sort((a, b) => a.scheduledTime.getTime() - b.scheduledTime.getTime());
  const running = open.filter(c => c.status === 'in-progress');
  const nextClass = running.length ? undefined : open.find(c => c.hasStartTime !== false);
  // An untimed class could be running order first, so its show counts beside the next one's.
  const candidates = running.length
    ? running
    : open.filter(c => !nextClass || c === nextClass || c.hasStartTime === false);
  const showIds = new Set(candidates.map(c => c.showId));
  const ringsideShowId = showIds.size === 1 ? candidates[0].showId : null;
  const minutesUntilNext = nextClass
    ? Math.max(0, Math.round((nextClass.scheduledTime.getTime() - now) / 60000))
    : null;
  return {
    completedCount,
    totalEntries,
    judgedEntries,
    completionRate,
    entryCountsStatus,
    entryCountsAvailableAssignments: availableAssignments.length,
    entryCountsAssignmentCount: assignments.length,
    nextClass,
    minutesUntilNext,
    ringsideShowId,
  };
}
