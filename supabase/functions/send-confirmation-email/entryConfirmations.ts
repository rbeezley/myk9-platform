// The full confirmation, once per exhibitor per show (MYK9-1999). Deno-free so vitest can import it.
//
// An entry is confirmed when its entry is accepted and its armband exists: the
// auto_assign_armband_on_accept trigger gives the armband in the same write that accepts it
// (entry_status 'confirmed'). The scheduled send-confirmation-email run gathers every such entry
// that has not had its confirmation, on a published show that is not over, and sends ONE email
// per exhibitor per show listing them all. An entry accepted after her email went out is gathered
// by a later run and gets an email of its own.
//
// Why this is also the "Entry accepted" email: the secretary's accept and this confirmation fire
// at the same moment, so on a published show that is not over the app no longer sends its own
// accepted email (decisionEmail.ts, MYK9-1999); this one says it.
//
// Once only, per entry (MYK9-2088): an entry is LEASED (confirmation_claimed_until = now + 15
// minutes) before the send, and only an unsent, still-confirmed entry with no live lease can be
// leased, so two overlapping runs cannot both send it. confirmation_email_sent_at is stamped only
// after the provider accepts. A run that dies leaves a lease that expires, and the next run sends
// again under the same Resend idempotency key (derived from the leased ids and their acceptance
// generations), so a send that did go out is deduplicated, not repeated. A refused send releases
// the lease and marks 'failed'; the daily run retries those.
// Residual case: a crash after the provider accepted, then a retry whose entry set differs (an
// entry accepted or withdrawn meanwhile) or that falls past Resend's 24h window, sends a second
// copy; the sent stamp is retried inline to keep that window small.
//
// The quiet period: an entry is gathered only once it has gone CONFIRMATION_QUIET_MS without a
// change, so an Accept the secretary undoes (or keeps editing) is not emailed.

import { formatClassLabel } from '../generate-premium/trialJudges.ts';
import { myShowsUrl } from '../_shared/exhibitorEmailDetails.ts';
import { showPublicFacts } from '../_shared/showPublicFacts.ts';
import { entryOwnerId } from '../_shared/exhibitorRecipient.ts';
import {
  resolveDogIdentityForOrganization,
  type DogRegistrationLike,
} from '../_shared/dogIdentity.ts';
import type { HeritageEmailData } from './heritage-email.ts';
import type { ConfirmationEmailRunRow } from './confirmation-email-shared.ts';
import { registryEmailLanguage, type RegistryEmailLanguage } from './registryLanguage.ts';
import { buildTrialLabelMap } from './trialLabel.ts';
import { compareText, trialOrder } from './trialOrder.ts';
import { licensingLines } from './licensingLines.ts';
import { formatEntryFee } from './entryFee.ts';
import { buildVenueMapAssets } from './venue-directions.ts';
import { getPublishedExperienceHospitalityNotes } from './published-experience.ts';

/** How long an accepted entry must go unchanged before it is emailed. */
export const CONFIRMATION_QUIET_MS = 10 * 60 * 1000;
/**
 * How long a claim holds. A run is bounded by the edge function's wall clock (a few minutes at
 * most: 50 exhibitors, each send retried within seconds), so 15 minutes always outlives a live
 * run, while a dead run's entries come back within the next 15-minute cron tick or two. It is far
 * inside Resend's 24-hour idempotency window, so a retry after expiry is deduplicated.
 */
export const CONFIRMATION_LEASE_MS = 15 * 60 * 1000;
/** Exhibitors emailed per run; the rest wait for the next run. */
export const CONFIRMATION_MAX_EMAILS_PER_RUN = 50;
/** Candidate entries read per run. */
export const CONFIRMATION_ROW_LIMIT = 500;
/** A show is emailed while it is published and not over (same set as showSendsDecisionEmailsUnasked). */
export const CONFIRMATION_LIVE_SHOW_STATUSES = ['published', 'upcoming', 'in_progress'] as const;
const DEFAULT_TIME_ZONE = 'America/New_York';

export interface ConfirmationTrial {
  id: string;
  name: string | null;
  trial_number: string | null;
  display_order?: number | null;
  date: string | null;
  timezone: string | null;
  registry_id: string | null;
  /** The registry's number for this trial, printed only when saved. */
  event_number?: string | null;
  /** The secretary's free-text start time for the day ("8:00 AM"); only the reminder prints it. */
  planned_start_time?: string | null;
  /** With the two below, only orders same-day trials (`trialOrder`). */
  actual_start_time?: string | null;
  created_at?: string | null;
}

interface ConfirmationClub {
  authorized_at?: string | null;
  name: string | null;
  logo_url?: string | null;
  accent_color?: string | null;
}

export interface ConfirmationShow {
  id: string;
  name: string;
  status: string | null;
  /** Where an exhibitor's reply goes (MYK9-2802). */
  secretary_email?: string | null;
  start_date: string;
  end_date: string;
  /** The address as the secretary typed it; the only address field the show wizard fills. */
  location?: string | null;
  venue_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip_code: string | null;
  latitude: number | null;
  longitude: number | null;
  organization: string | null;
  /** The club's record (R2-a): the name every exhibitor email prints. Null when unreadable. */
  clubs?: ConfirmationClub | ConfirmationClub[] | null;
  /** The show's own branding, over the club's (MYK9-3369). */
  accent_color?: string | null;
  logo_url?: string | null;
  confirmation_message: string | null;
  style?: string | null;
  experience_is_published?: boolean | null;
  experience_published_style?: string | null;
  experience_published_content?: {
    supplemental?: { hospitalityNotes?: string | null } | null;
  } | null;
  trials: ConfirmationTrial[];
}

export interface ConfirmationEntry {
  id: string;
  show_id: string;
  trial_id: string | null;
  class_id: string | null;
  registration_id: string | null;
  handler_id: string | null;
  dog_id: string | null;
  armband: string | null;
  entry_fee: number | null;
  /** 'pending' never tried, 'failed' tried before (the missing-address log is written once). */
  confirmation_email_status?: string | null;
  /** 'pending' never tried, 'failed' tried before (MYK9-2113: the reminder's own mark). */
  reminder_email_status?: string | null;
  /** The reminder's claim stamp and the row's last change (a failed attempt bumps updated_at). */
  reminder_email_sent_at?: string | null;
  updated_at?: string | null;
  dog: {
    name: string | null;
    call_name: string | null;
    breed: string | null;
    sex: string | null;
    /** MYK9-2506: the email goes to this person, the dog's owner. */
    owner_id?: string | null;
    registrations?: readonly DogRegistrationLike[] | null;
  } | null;
  class: {
    name: string | null;
    level: string | null;
    element: string | null;
    section: string | null;
  } | null;
}

/** The dog embed both entry reads select. */
export const ENTRY_DOG_EMBED =
  'dog:dogs(name, call_name, breed, sex, owner_id, registrations:dog_registrations(id, organization, registered_name, is_primary, created_at))';
/** The class embed both entry reads select (confirmation and reminder). */
export const ENTRY_CLASS_EMBED = 'class:classes(name, level, element, section)';

export interface ConfirmationRecipient {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
}

/** One exhibitor's confirmation for one show. */
export interface ConfirmationGroup {
  key: string;
  showId: string;
  registrationId: string | null;
  handlerId: string | null;
  /** MYK9-2506: the dog owner the email goes to; null when the dog has none on file. */
  ownerId: string | null;
  entries: ConfirmationEntry[];
}

/**
 * Who a batch run read as recipients: the dog owners, by person id. `ownersRead` is false when
 * that read failed, which is never taken to mean "no owner".
 */
export interface OwnerRecipients {
  byOwner: Map<string, ConfirmationRecipient>;
  ownersRead: boolean;
}

export type ConfirmationScope = 'new' | 'all';

/** The calendar date (YYYY-MM-DD) in a time zone. */
export function dateInZone(now: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TIME_ZONE }).format(now);
  }
}

/** The show's zone: its first trial's, by date then id, as getTrialTimezone reads one. */
export function showTimeZone(trials: readonly ConfirmationTrial[]): string {
  const [first] = [...trials].sort((a, b) => {
    if (a.date !== b.date) {
      if (a.date == null) return 1;
      if (b.date == null) return -1;
      return a.date < b.date ? -1 : 1;
    }
    return a.id < b.id ? -1 : 1;
  });
  const zone = first?.timezone?.trim();
  if (!zone) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** Published (or upcoming or under way) and not past its last day in its own time zone. */
export function showTakesConfirmations(show: ConfirmationShow, now: Date): boolean {
  if (!(CONFIRMATION_LIVE_SHOW_STATUSES as readonly string[]).includes(show.status ?? '')) {
    return false;
  }
  return show.end_date.slice(0, 10) >= dateInZone(now, showTimeZone(show.trials));
}

/** The show's registry (one per show): its trials' registry_id. */
export function showRegistry(show: ConfirmationShow): RegistryEmailLanguage {
  return registryEmailLanguage(show.trials.find(trial => trial.registry_id)?.registry_id ?? null);
}

/**
 * One group per exhibitor per show: her registration, else the entry's handler, split by dog
 * owner (MYK9-2506). The email goes to the dog's owner, so a form with two owners' dogs is two
 * emails, each about only that owner's dogs.
 */
export function groupConfirmationsByExhibitor(entries: ConfirmationEntry[]): ConfirmationGroup[] {
  const groups = new Map<string, ConfirmationGroup>();
  for (const entry of entries) {
    const who = entry.registration_id
      ? `registration:${entry.registration_id}`
      : entry.handler_id
        ? `handler:${entry.handler_id}`
        : `entry:${entry.id}`;
    const ownerId = entryOwnerId(entry);
    const key = `${entry.show_id}:${who}:owner:${ownerId ?? 'none'}`;
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else
      groups.set(key, {
        key,
        showId: entry.show_id,
        registrationId: entry.registration_id,
        handlerId: entry.registration_id ? null : entry.handler_id,
        ownerId,
        entries: [entry],
      });
  }
  return [...groups.values()];
}

/** The generation an entry with no 'confirmed' history row carries. */
export const NO_ACCEPTANCE_GENERATION = 'none';

export interface AcceptanceHistoryRow {
  id: string;
  entry_id: string;
  changed_at: string;
}

/** Each entry's latest acceptance row id (changed_at, then id, descending); none: absent. */
export function latestAcceptanceGenerations(
  rows: readonly AcceptanceHistoryRow[]
): Map<string, string> {
  const latest = new Map<string, AcceptanceHistoryRow>();
  for (const row of rows) {
    const best = latest.get(row.entry_id);
    if (
      !best ||
      row.changed_at > best.changed_at ||
      (row.changed_at === best.changed_at && row.id > best.id)
    ) {
      latest.set(row.entry_id, row);
    }
  }
  return new Map([...latest].map(([entryId, row]) => [entryId, row.id]));
}

/**
 * Resend's idempotency key for one email: the show, the exhibitor and the entries it covers,
 * each with its acceptance generation (the id of its latest entry_status_history row into
 * 'confirmed'). An entry returned to review and accepted again gets a new generation, so its
 * second confirmation is a new message; a retry after a failed send keeps the same generation
 * and so the same key.
 */
export async function confirmationIdempotencyKey(
  group: Pick<ConfirmationGroup, 'key'>,
  entryIds: string[],
  generations: ReadonlyMap<string, string>
): Promise<string> {
  const covered = [...entryIds]
    .sort()
    .map(id => `${id}:${generations.get(id) ?? NO_ACCEPTANCE_GENERATION}`)
    .join(',');
  const data = new TextEncoder().encode(`${group.key}|${covered}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  return `entry-confirmation:${hex.slice(0, 48)}`;
}

function formatTrialDay(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const month = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${weekday} ${d.getUTCDate()} ${month}`;
}

function formatDateRange(start: string, end: string): string {
  const s = new Date(`${start.slice(0, 10)}T12:00:00Z`);
  const e = new Date(`${end.slice(0, 10)}T12:00:00Z`);
  const month = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  if (s.getTime() === e.getTime()) return `${s.getUTCDate()} ${month(s)} ${s.getUTCFullYear()}`;
  return s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear()
    ? `${s.getUTCDate()} to ${e.getUTCDate()} ${month(s)} ${s.getUTCFullYear()}`
    : `${s.getUTCDate()} ${month(s)} to ${e.getUTCDate()} ${month(e)} ${e.getUTCFullYear()}`;
}

function dogLabel(entry: ConfirmationEntry): string {
  return entry.dog?.call_name?.trim() || entry.dog?.name?.trim() || 'Your dog';
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The subject: one entry or several, always naming the show. */
export function confirmationSubject(showName: string, entryCount: number): string {
  return entryCount === 1
    ? `Your entry to ${showName} is accepted`
    : `Your entries to ${showName} are accepted`;
}

/** What the email says, for the style builders. */
export function buildConfirmationEmailData(args: {
  show: ConfirmationShow;
  entries: ConfirmationEntry[];
  recipient: ConfirmationRecipient | null;
  judgeByClass: ReadonlyMap<string, string>;
  confirmationNumber: string | null;
  siteUrl: string | null | undefined;
  /** The reminder prints each day's start time when the trial has one; the confirmation never does. */
  includeStartTimes?: boolean;
}): HeritageEmailData {
  const { show, judgeByClass } = args;
  const registry = showRegistry(show);
  const numerals = buildTrialLabelMap(show.trials);
  const order = trialOrder(show.trials);
  const trialById = new Map(show.trials.map(trial => [trial.id, trial]));
  const dogs = [...new Map(args.entries.map(entry => [entry.dog_id ?? entry.id, entry])).values()];
  const severalDogs = dogs.length > 1;

  const keyed = args.entries.map(entry => {
    const trial = entry.trial_id ? trialById.get(entry.trial_id) : undefined;
    const classLabel = (entry.class && formatClassLabel(entry.class)) || 'Class';
    const startTime = args.includeStartTimes ? trial?.planned_start_time?.trim() : '';
    const day = formatTrialDay(trial?.date ?? null);
    const run: ConfirmationEmailRunRow = {
      numeral: (entry.trial_id && numerals.get(entry.trial_id)) || 'Trial',
      dayLabel: startTime ? `${day} · ${startTime}` : day,
      classLabel: severalDogs ? `${dogLabel(entry)}: ${classLabel}` : classLabel,
      judgeName: (entry.class_id && judgeByClass.get(entry.class_id)) || 'To be announced',
      armband: entry.armband,
    };
    const position = order.get(entry.trial_id ?? '') ?? Number.MAX_SAFE_INTEGER;
    return { run, position, dog: dogLabel(entry), classLabel };
  });
  // By day, then trial order, then dog and class.
  keyed.sort(
    (a, b) =>
      a.position - b.position ||
      compareText(a.dog, b.dog) ||
      compareText(a.classLabel, b.classLabel)
  );
  const runs = keyed.map(item => item.run);
  const enteredTrials = new Set(args.entries.map(entry => entry.trial_id));
  const licensedTrials = show.trials
    .filter(trial => enteredTrials.has(trial.id))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .map(trial => ({
      label: numerals.get(trial.id) ?? 'Trial',
      day: formatTrialDay(trial.date),
      eventNumber: trial.event_number,
    }));

  // MYK9-2635: the same club and venue the public page, the premium and the calendar print.
  const club = Array.isArray(show.clubs) ? (show.clubs[0] ?? null) : (show.clubs ?? null);
  const facts = showPublicFacts(show, club);
  const venue = facts.venue;
  const only = severalDogs ? null : dogs[0];
  const totalFees = args.entries.reduce((sum, entry) => sum + Number(entry.entry_fee ?? 0), 0);
  const salutation =
    [args.recipient?.firstName, args.recipient?.lastName].filter(Boolean).join(' ') || 'Exhibitor';

  return {
    // No map for "Venue to be announced": the map links the venue it names.
    venueMap: buildVenueMapAssets(show.latitude, show.longitude, facts.venueKnown ? venue : null),
    // The club's record, never `organization`: that column is the registry ("AKC").
    clubName: facts.clubName,
    clubEstablished: null,
    clubCity: [show.city, show.state].filter(Boolean).join(', ') || null,
    showTitle: show.name,
    dateRange: formatDateRange(show.start_date, show.end_date),
    salutation,
    // MYK9-3554: the name the entry blank prints: this registry's registration.
    dogName: only
      ? resolveDogIdentityForOrganization(only.dog?.registrations, registry.id).registeredName ||
        only.dog?.name?.trim() ||
        dogLabel(only)
      : joinNames(dogs.map(entry => dogLabel(entry))),
    dogCallName: only?.dog?.call_name ?? null,
    dogBreed: only?.dog?.breed ?? null,
    dogSex: only?.dog?.sex ?? null,
    runs,
    runCount: runs.length,
    totalFeesFormatted: formatEntryFee(totalFees),
    receiptNumber: args.confirmationNumber,
    venue,
    doorsTime: null,
    firstClassTime: null,
    parkingNotes: null,
    hospitalityNotes: getPublishedExperienceHospitalityNotes(show),
    cratingNotes: null,
    secretaryEmail: null,
    secretaryPhone: null,
    trialUrl: myShowsUrl(args.siteUrl),
    trialChairName: null,
    trialChairTitle: null,
    memberClubLanguage: registry.memberClubLanguage,
    licensingLines: licensingLines(registry.licenseLanguage, licensedTrials),
    secretaryNote: show.confirmation_message,
  };
}
