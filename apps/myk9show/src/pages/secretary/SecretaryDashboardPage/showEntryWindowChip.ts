import {
  entryWindowPhase,
  resolveEntryWindow,
  type EntryWindowFields,
} from '@/features/_shared/entryWindowMoment';
import { countdown } from '@/features/show-map/cockpit/entryStatusCardModel';

/**
 * MYK9-3315: what an Upcoming card says about entries. It reads the show's entry window through
 * the same primitives as Entry Forms' status card (`resolveEntryWindow` + `entryWindowPhase`, in
 * the show's zone) and its countdown words, so the two surfaces cannot disagree. A published
 * status alone never means "open": the window decides.
 */
export interface ShowEntryChip {
  label: string;
  color: 'green' | 'amber' | 'stone';
  /** "Entries close in 3 days" while entries are open, for the line beside the chip. */
  closesIn: string | null;
  /** Closing within a week: the card takes the warning border. */
  urgent: boolean;
}

/** "Entries close in 3 days": the one wording of the closing countdown, on the card and the strip. */
export function entriesCloseText(closesAt: Date, now: Date): string {
  return countdown(closesAt, now, 'Closes').replace(/^Closes/, 'Entries close');
}

/** "Entries open in 3 days": the opening countdown, worded like its closing twin. */
export function entriesOpenText(opensAt: Date, now: Date): string {
  return countdown(opensAt, now, 'Opens').replace(/^Opens/, 'Entries open');
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TWO_WEEKS_MS = 2 * WEEK_MS;

export function showEntryChip(
  fields: EntryWindowFields,
  timeZone: string,
  now: Date
): ShowEntryChip {
  const window = resolveEntryWindow(fields, timeZone);
  if (!window.opensAt || !window.closesAt) {
    return { label: 'Entry dates not set', color: 'amber', closesIn: null, urgent: false };
  }
  const phase = entryWindowPhase(window, now);
  if (phase === 'not_yet_open') {
    return {
      label: entriesOpenText(window.opensAt, now),
      color: 'stone',
      closesIn: null,
      urgent: false,
    };
  }
  if (phase === 'closed') {
    return { label: 'Entries closed', color: 'stone', closesIn: null, urgent: false };
  }
  const left = window.closesAt.getTime() - now.getTime();
  return {
    label: 'Entries open',
    color: 'green',
    closesIn: left <= TWO_WEEKS_MS ? entriesCloseText(window.closesAt, now) : null,
    urgent: left <= WEEK_MS,
  };
}
