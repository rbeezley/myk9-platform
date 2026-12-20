import {
  entryWindowPhase,
  entryZoneAbbreviation,
  formatEntryClock,
  formatEntryDay,
  resolveEntryWindow,
  type EntryWindow,
  type EntryWindowFields,
} from '@/features/_shared/entryWindowMoment';

/**
 * MYK9-3058: the words and the one main action of Show Desk's Entry status card. Pure, so each
 * state is tested without rendering. It decides nothing about publishing: the steps are counted
 * by the existing publish list, and the card only points at it.
 */

export type EntryStatusTone = 'warn' | 'info' | 'ok';

export type EntryStatusAction =
  | { kind: 'finish-steps'; count: number; partial?: boolean }
  | { kind: 'edit-dates'; everyone?: true }
  | { kind: 'publish' }
  | { kind: 'late-entry' }
  | { kind: 'copy-link' }
  | { kind: 'preview' }
  | { kind: 'retry' };

export interface EntryStatusCardModel {
  tone: EntryStatusTone;
  pill: string;
  /** The largest line: the opening or closing moment, or the alert. */
  headline: string;
  detail: string;
  primary: EntryStatusAction | null;
  secondary: EntryStatusAction[];
}

/** How the publish steps read: counted, still being read, or unreadable (offline or failed). */
export type PublishStepsState =
  /** `partial`: a registry source did not read, so `count` is a floor ("N+"), never all clear. */
  | { state: 'ready'; count: number; partial?: boolean }
  | { state: 'checking' }
  | { state: 'unavailable'; offline: boolean };

export interface EntryStatusCardInput extends EntryWindowFields {
  status: string;
  timeZone: string;
  now: Date;
  steps: PublishStepsState;
}

const PUBLIC_STATUSES = ['published', 'upcoming', 'in_progress'];
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function moment(day: string | null, time: string, instant: Date | null, timeZone: string) {
  const label = formatEntryDay(day, 'long');
  if (!label || !instant) return '';
  const zone = entryZoneAbbreviation(instant, timeZone);
  return `${label} at ${formatEntryClock(time)}${zone ? ` ${zone}` : ''}`;
}

/** The close moment is the last minute entries are taken, not the first one refused. */
function closeMoment(window: EntryWindow) {
  const lastMinute = window.closesAt ? new Date(window.closesAt.getTime() - 60_000) : null;
  return moment(window.closeDay, window.closeTime, lastMinute, window.timeZone);
}

function countdown(target: Date, now: Date, verb: 'Opens' | 'Closes'): string {
  const ms = target.getTime() - now.getTime();
  if (ms < HOUR_MS) return `${verb} in under an hour`;
  if (ms < DAY_MS) {
    const hours = Math.round(ms / HOUR_MS);
    return `${verb} in ${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const days = Math.ceil(ms / DAY_MS);
  return `${verb} in ${days} day${days === 1 ? '' : 's'}`;
}

const DATES = { kind: 'edit-dates' } as const;
const PUBLISH = { kind: 'publish' } as const;
const LATE_ENTRY = { kind: 'late-entry' } as const;
const PREVIEW = { kind: 'preview' } as const;
const COPY = { kind: 'copy-link' } as const;

/** Null for a show that has no entry story to tell (cancelled, completed). */
export function buildEntryStatusCard(input: EntryStatusCardInput): EntryStatusCardModel | null {
  const { status, timeZone, now, steps } = input;
  const isDraft = status === 'draft';
  if (!isDraft && !PUBLIC_STATUSES.includes(status)) return null;

  const window = resolveEntryWindow(input, timeZone);
  const opens = moment(window.openDay, window.openTime, window.opensAt, timeZone);
  const closes = closeMoment(window);

  if (!window.opensAt || !window.closesAt) {
    return {
      tone: 'warn',
      pill: 'Action needed',
      headline: 'Set when entries open and close',
      detail: 'Exhibitors cannot enter until both dates are set.',
      primary: DATES,
      secondary: [],
    };
  }

  const phase = entryWindowPhase(window, now);

  if (isDraft) {
    if (steps.state === 'unavailable') {
      return {
        tone: 'info',
        pill: 'Unable to check',
        headline: opens,
        detail: steps.offline
          ? 'Dates are from this device. Whether the show can publish needs a connection.'
          : 'Dates are from this device. The publishing check did not finish.',
        primary: steps.offline ? null : { kind: 'retry' },
        secondary: [DATES],
      };
    }
    if (steps.state === 'checking') {
      return {
        tone: 'info',
        pill: 'Checking',
        headline: opens,
        detail: `Closes ${closes}.`,
        primary: null,
        secondary: [DATES],
      };
    }
    const partial = steps.partial === true;
    const n = partial ? `${steps.count}+` : `${steps.count}`;
    if (phase === 'closed') {
      return {
        tone: 'warn',
        pill: 'Action needed',
        headline: 'The entry dates have already passed',
        detail: `Entries were set to close ${closes}. Change the dates before publishing.`,
        primary: DATES,
        secondary: [],
      };
    }
    if (phase === 'open') {
      // The scheduled opening has passed and the show is still a draft: nobody could enter.
      const why =
        steps.count > 0
          ? `${steps.count === 1 && !partial ? 'One issue is' : `${n} issues are`} preventing exhibitors from entering.`
          : 'The show is not published, so exhibitors cannot enter.';
      return {
        tone: 'warn',
        pill: 'Action needed',
        headline: 'Entries did not open as scheduled',
        detail: `Entries were scheduled to open ${opens}. ${why}`,
        primary: steps.count > 0 ? { kind: 'finish-steps', count: steps.count, partial } : PUBLISH,
        secondary: [DATES, PREVIEW],
      };
    }
    if (steps.count > 0) {
      return {
        tone: 'warn',
        pill: 'Action needed',
        headline: opens,
        detail: `Closes ${closes}. Not published yet, so exhibitors cannot enter.`,
        primary: { kind: 'finish-steps', count: steps.count, partial },
        secondary: [DATES],
      };
    }
    if (partial) {
      // Nothing found, but part of the check did not read: not "Ready to publish".
      return {
        tone: 'info',
        pill: 'Unable to check',
        headline: opens,
        detail: 'Some publishing requirements could not be checked yet.',
        primary: null,
        secondary: [DATES],
      };
    }
    return {
      tone: 'info',
      pill: 'Ready to publish',
      headline: opens,
      detail: `Closes ${closes}. Exhibitors cannot see the show until you publish it.`,
      primary: PUBLISH,
      secondary: [PREVIEW, DATES],
    };
  }

  // Published: the window decides.
  if (phase === 'not_yet_open') {
    return {
      tone: 'info',
      pill: countdown(window.opensAt, now, 'Opens'),
      headline: opens,
      detail: `Closes ${closes}.`,
      primary: null,
      secondary: [COPY, PREVIEW, DATES],
    };
  }
  if (phase === 'closed') {
    return {
      tone: 'info',
      pill: 'Entries closed',
      headline: `Closed ${closes}`,
      detail: 'You can still add late or phone entries yourself.',
      primary: LATE_ENTRY,
      // Reopening entries for one exhibitor is Add late entry; this moves the dates for everyone.
      secondary: [{ kind: 'edit-dates', everyone: true }],
    };
  }
  return {
    tone: 'ok',
    pill: 'Entries open',
    headline: `Closes ${closes}`,
    detail: countdown(window.closesAt, now, 'Closes') + '.',
    primary: null,
    secondary: [COPY, PREVIEW, DATES],
  };
}
