// The show's public facts: the one rule for the club name, venue, closing date, entry limit and
// fees that every public surface prints (MYK9-2635, plan-one-rule-one-place.md Rule 2).
//
// Deno-safe on purpose: it imports only the Deno-free exhibitorEmailDetails.ts, no app code and
// no DOM. The public show page (buildLandingData) and the premium PDF facts import it from the
// app; generate-premium, the confirmation, registration and show-changed emails and the
// calendar feed import it in the edge functions. A surface that prints one of these facts reads
// it here, never from its own copy of the columns.

import { formatVenueLines } from './exhibitorEmailDetails.ts';

/**
 * Printed when no club name can be read (a signed-out visitor, a deleted club, an offline device
 * without the club). Never the show's organization field: that is the registry ("AKC").
 */
export const HOST_CLUB_FALLBACK = 'the host club';

/** Printed when the show has no venue or address yet. */
export const VENUE_TO_BE_ANNOUNCED = 'Venue to be announced';

/** The show columns a venue is built from (the address the wizard saves is `location`). */
export interface ShowPublicVenueFields {
  location?: string | null | undefined;
  venue_name?: string | null | undefined;
  address?: string | null | undefined;
  city?: string | null | undefined;
  state?: string | null | undefined;
  zip_code?: string | null | undefined;
}

/** The show columns the public facts are built from. Every field is optional. */
export interface ShowPublicFactsShow extends ShowPublicVenueFields {
  entry_close_date?: string | null | undefined;
  max_total_entries?: number | string | null | undefined;
  pre_entry_fee?: number | string | null | undefined;
  day_of_show_fee?: number | string | null | undefined;
}

/** The club row as the caller could read it; null or undefined when it could not. */
export interface ShowPublicFactsClub {
  name?: string | null | undefined;
}

export interface ShowPublicFacts {
  /** The club's record name (R2-a, owner 2026-12-01), else the saved copy, else "the host club". */
  clubName: string;
  /** False when clubName is the fallback. */
  clubKnown: boolean;
  /** Venue name and address, one entry per printed line; [] when the show has none. */
  venueLines: string[];
  /** The venue one line per row (emails), or "Venue to be announced". */
  venue: string;
  /** The venue on one line (page, premium, calendar LOCATION), or "Venue to be announced". */
  venueOneLine: string;
  /** False when venue and venueOneLine are the fallback. */
  venueKnown: boolean;
  /**
   * The show's closing date (YYYY-MM-DD), the one the server enforces (MYK9-2686); null prints
   * nothing. Trials have no closing date of their own.
   */
  entryCloseDate: string | null;
  /** The show's total entry limit as a positive whole number, or null (no limit). */
  entryLimit: number | null;
  /** The first-entry fee as set, a deliberate 0 included; null when unset (no line). */
  preEntryFee: number | null;
  /** The day-of fee when above 0, else null: blank or 0 means "follow the pre-entry fee". */
  dayOfFee: number | null;
}

/** The first non-blank name, trimmed, or null. */
function firstName(candidates: ReadonlyArray<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

/**
 * The club name a public surface prints: the club's record, then the saved copy the caller
 * holds (the app's replicated show), then "the host club".
 */
export function publicClubName(
  club: ShowPublicFactsClub | null | undefined,
  savedClubName?: string | null
): string {
  return firstName([club?.name, savedClubName]) ?? HOST_CLUB_FALLBACK;
}

/**
 * The club name for initials, monograms and show codes: '' when it is the fallback, so no
 * identifier is invented from "the host club". Prose prints the fallback as is.
 */
export function clubNameForInitials(clubName: string | null | undefined): string {
  const trimmed = clubName?.trim() ?? '';
  return trimmed === HOST_CLUB_FALLBACK ? '' : trimmed;
}

/** The shows.max_total_entries value as a positive whole number, or null (no limit). */
export function normalizeEntryLimit(value: unknown): number | null {
  const n = typeof value === 'string' ? Number.parseInt(value, 10) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * A fee a show PRINTS: the amount when it is above 0, otherwise null (MYK9-2644).
 *
 * A blank or 0 day-of fee means "no separate day-of tier, follow the pre-entry fee" (migration
 * 20260829030000), never "day-of entries are free". So "Day-of: $0" must not appear on the
 * premium, the public show pages or the show overview; they print no day-of line instead. A club
 * that takes no day-of entries leaves the fee blank and closes entries before the show.
 */
export function printableDayOfFee(raw: number | string | null | undefined): number | null {
  const amount = typeof raw === 'string' ? Number.parseFloat(raw.replace(/[$,\s]/g, '')) : raw;
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : null;
}

/**
 * The first-entry fee a show prints: any amount the club set, a deliberate 0 included (a free
 * show says so), or null when no fee was entered. Unlike the day-of fee, 0 is not "follow".
 */
export function printableFirstEntryFee(raw: number | string | null | undefined): number | null {
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const amount = typeof raw === 'string' ? Number.parseFloat(raw.replace(/[$,\s]/g, '')) : raw;
  return typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 ? amount : null;
}

/** The venue lines, or [] when the show has no venue name or address. */
export function publicVenueLines(show: ShowPublicVenueFields | null | undefined): string[] {
  const lines = formatVenueLines(
    show
      ? {
          location: show.location ?? null,
          venue_name: show.venue_name ?? null,
          address: show.address ?? null,
          city: show.city ?? null,
          state: show.state ?? null,
          zip_code: show.zip_code ?? null,
        }
      : null
  );
  return lines ? lines.split('\n') : [];
}

/** The show's public facts. `savedClubName` is the caller's saved copy, used when `club` is unreadable. */
export function showPublicFacts(
  show: ShowPublicFactsShow | null | undefined,
  club: ShowPublicFactsClub | null | undefined,
  savedClubName?: string | null
): ShowPublicFacts {
  const knownClubName = firstName([club?.name, savedClubName]);
  const venueLines = publicVenueLines(show);
  const venueKnown = venueLines.length > 0;
  return {
    clubName: knownClubName ?? HOST_CLUB_FALLBACK,
    clubKnown: knownClubName !== null,
    venueLines,
    venue: venueKnown ? venueLines.join('\n') : VENUE_TO_BE_ANNOUNCED,
    venueOneLine: venueKnown ? venueLines.join(', ') : VENUE_TO_BE_ANNOUNCED,
    venueKnown,
    entryCloseDate: show?.entry_close_date?.trim() || null,
    entryLimit: normalizeEntryLimit(show?.max_total_entries),
    preEntryFee: printableFirstEntryFee(show?.pre_entry_fee),
    dayOfFee: printableDayOfFee(show?.day_of_show_fee),
  };
}
