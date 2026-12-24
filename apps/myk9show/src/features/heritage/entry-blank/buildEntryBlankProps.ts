import { utcCalendarDate } from '@/features/_shared/isDayOfShowEntry';
import { getTrialRegistry, getTrialTimezone } from '@/features/registries';
import {
  resolveDogIdentityForOrganization,
  type DogRegistrationLike,
} from '@/features/dogs/identity';
import {
  getScentWorkSport,
  scentWorkGrid,
  scentWorkSpecialElementLabels,
} from '@/features/registries/scentWork';
import { toRoman } from '@/features/heritage/landing/useHeritageLandingData';
import { formatFee } from '@/utils/format';
import {
  getShowEntryFee,
  type ShowFeeInfo,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { buildClassGrid } from './classGrid';
import type {
  EntryBlankDog,
  EntryBlankFees,
  EntryBlankLevelCell,
  EntryBlankMailTo,
  EntryBlankOwner,
  EntryBlankProps,
  EntryBlankTrialRow,
} from './types';

// ─── Input types ──────────────────────────────────────────────────────────────
//
// These mirror the Supabase Row shapes we care about. We use intersection types
// rather than importing the full generated DB types so this module compiles even
// before `supabase gen types` runs with the migration-192 columns.

interface ShowInput {
  name: string;
  start_date: string;
  end_date: string;
  entry_close_date?: string | null;
  pre_entry_fee?: number | null;
  day_of_show_fee?: number | null;
  organization?: string | null;
  // MYK9-662 column (may be absent until type-regen).
  junior_handler_fee?: number | null;
  logo_url?: string | null;
  accent_color?: string | null;
}

interface TrialInput {
  id: string;
  date: string;
  trial_number?: string | null;
  event_number?: string | null;
  display_order?: number | null;
  // migration-192 columns (may be absent until type-regen)
  timezone?: string | null;
  registry_id?: string | null;
}

interface ClassInput {
  id: string;
  trial_id: string;
  level?: string | null;
  element?: string | null;
  section?: string | null;
  name?: string | null;
  /** The class's own fee (MYK9-1931); zero or absent means the show's fee applies. */
  entry_fee?: number | null;
}

interface JudgeInput {
  trial_id: string;
  judgeName: string;
}

interface ClubInput {
  name: string;
}

interface SecretaryInput {
  name?: string | null;
  poBox?: string | null;
  cityStateZip?: string | null;
  email?: string | null;
  emailSubject?: string | null;
}

interface EntryInput {
  /** Every class this dog entered; one blank covers them all (MYK9-3542). */
  selections?: ReadonlyArray<{ trial_id: string; class_id: string }>;
  /** The total for those classes. */
  entry_fee?: number | null;
  payment_status?: string | null;
  payment_method?: string | null;
}

interface DogInput {
  name?: string | null;
  call_name?: string | null;
  color?: string | null;
  sex?: string | null;
  date_of_birth?: string | null;
  /**
   * The dog's `dog_registrations` rows. Registered name, breed, variety, and
   * registration number are read from the registration for the TRIAL'S
   * sanctioning organization — never from `dogs.akc_number` (which nothing in
   * the app writes; the flat column is NULL for every row) and never from
   * another organization's registration. MYK9-90.
   *
   * Callers must include `id` and `created_at` on these rows (selecting
   * `dog_registrations(*)`, as every `reads.ts` embed does, satisfies this).
   * They are the resolver's tiebreak fields: `UNIQUE (dog_id, organization)`
   * is an exact-string constraint, so one dog can hold both `AKC` and
   * `AKC (American Kennel Club)` rows, and without the ordering fields the
   * comparator ties and the printed registration number becomes dependent on
   * row order.
   */
  registrations?: readonly DogRegistrationLike[] | null;
}

interface PersonInput {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip_code?: string | null;
}

// ─── Entry fee ────────────────────────────────────────────────────────────────

/**
 * The fee a mail-in exhibitor should expect, asked of checkout's own `getShowEntryFee` for an
 * early and a late entry. WHEN the later price starts depends on the close date, the first show
 * day, the early-discount date and the time zone, so the blank names both prices and leaves the
 * dates to the premium list. No fee set means checkout refuses the entry, so none is guessed.
 */
function entryFeeLine(show: ShowInput, classes: readonly ClassInput[]): string {
  const feeInfo: ShowFeeInfo = {
    preEntryFee: show.pre_entry_fee?.toString() ?? '',
    dayOfShowFee: show.day_of_show_fee?.toString(),
    startDate: show.start_date,
  };
  const classFees = classes.length ? classes.map(c => c.entry_fee ?? undefined) : [undefined];
  // Per class, the prices checkout can actually charge: 0 is never one (it refuses the entry).
  const priceSets = new Set(
    classFees.map(fee => {
      const prices = [false, true].map(late => getShowEntryFee(feeInfo, fee, late));
      return JSON.stringify([...new Set(prices.filter(price => price > 0))]);
    })
  );
  if (priceSets.size > 1) return 'varies by class, see the premium list';
  const [first, second] = JSON.parse([...priceSets][0]!) as number[];
  if (first === undefined) return 'ask the trial secretary';
  if (second === undefined) return `${formatFee(first)} per class`;
  return `${formatFee(first)} or ${formatFee(second)} per class by entry date, see the premium list`;
}

// ─── Date formatting ──────────────────────────────────────────────────────────

function formatTrialDate(isoDate: string): string {
  const d = new Date(isoDate + 'T00:00:00');
  const day = d.toLocaleDateString('en-US', { weekday: 'short' });
  const month = d.toLocaleDateString('en-US', { month: 'short' });
  const date = d.getDate();
  return `${day} ${date} ${month}`;
}

// Show dates are stored as midnight UTC of the calendar day they name.
const calendarDay = (value: string) => utcCalendarDate(value) ?? value;

function formatDateRange(startIso: string, endIso: string): string {
  const start = new Date(startIso + 'T00:00:00');
  const end = new Date(endIso + 'T00:00:00');
  const startDay = start.getDate();
  const endDay = end.getDate();
  const month = start.toLocaleDateString('en-US', { month: 'long' });
  const year = start.getFullYear();
  if (start.getMonth() === end.getMonth()) {
    return `${startDay} – ${endDay} ${month} ${year}`;
  }
  const endMonth = end.toLocaleDateString('en-US', { month: 'long' });
  return `${startDay} ${month} – ${endDay} ${endMonth} ${year}`;
}

function formatCloseDate(isoDate: string): string {
  const d = new Date(isoDate + 'T00:00:00');
  const day = d.getDate();
  const month = d.toLocaleDateString('en-US', { month: 'long' });
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

// ─── Trial numeral ────────────────────────────────────────────────────────────

/** Only a number saved on the trial is printed. */
function eventNumberLabel(trial: TrialInput): string | undefined {
  const number = trial.event_number?.trim();
  return number ? `Event number ${number}` : undefined;
}

function resolveNumeral(trial: TrialInput, index: number): string {
  if (trial.trial_number) return trial.trial_number;
  return toRoman(trial.display_order ?? index + 1);
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface BuildEntryBlankOptions {
  show: ShowInput;
  trials: TrialInput[];
  classes: ClassInput[];
  judges: JudgeInput[];
  club: ClubInput;
  secretary: SecretaryInput;
  /** Omit for blank mode; provide for pre-filled mode. */
  entry?: EntryInput | null;
  dog?: DogInput | null;
  owner?: PersonInput | null;
  handler?: PersonInput | null;
}

/** Entered classes grouped by level, so a full trial still fits Headline's narrow column. */
function enteredSummary(classes: BuildEntryBlankOptions['classes']): string {
  const byLevel = new Map<string, string[]>();
  for (const c of classes) {
    const level = [c.level, c.section].filter(Boolean).join(' ');
    byLevel.set(level, [...(byLevel.get(level) ?? []), c.element ?? c.name ?? '']);
  }
  return [...byLevel]
    .map(([level, elements]) => [level, elements.join(', ')].filter(Boolean).join(' '))
    .join('; ');
}

// Existing single-pass form assembly is intentionally kept intact for this
// narrow owner/handler contract fix; decomposing it is separate refactor work.
export function buildEntryBlankProps(opts: BuildEntryBlankOptions): EntryBlankProps {
  const { show, trials, classes, judges, club, secretary, entry, dog, owner, handler } = opts;
  // One form is mailed to one sanctioning body: the one the entry's trial is bound to, or
  // the first trial's on a blank. It names the grid, the agreement, the license line and
  // whose registration the dog fields carry. The selector trims and defaults to AKC (throws
  // in dev / falls back to AKC in prod for unknown ids).
  const selections = entry?.selections ?? [];
  const entryTrial = trials.find(t => selections.some(s => s.trial_id === t.id));
  const registry = getTrialRegistry(entryTrial ?? trials[0]);
  const sport = getScentWorkSport(registry.id);
  // Older callers supplied only `handler` when the handler was also the owner.
  // Keep that shape compatible while allowing designated handlers to remain
  // distinct from the registered owner on pre-filled forms.
  const ownerPerson = owner ?? handler;
  const ownerDisplayName = ownerPerson
    ? [ownerPerson.first_name, ownerPerson.last_name].filter(Boolean).join(' ')
    : null;
  const handlerDisplayName =
    owner && handler ? [handler.first_name, handler.last_name].filter(Boolean).join(' ') : null;
  const enteredIds = new Set(selections.map(s => s.class_id));
  const entered = classes.filter(c => enteredIds.has(c.id));

  // §II — trial rows
  const allTrials = [...trials].sort((a, b) => (a.display_order ?? 999) - (b.display_order ?? 999));
  // A filled form lists only its own body's trials, numbered as the show numbers them.
  const sortedTrials = entryTrial
    ? allTrials.filter(t => getTrialRegistry(t).id === registry.id)
    : allTrials;
  const formTrialIds = new Set(sortedTrials.map(t => t.id));
  const formClasses = entryTrial ? classes.filter(c => formTrialIds.has(c.trial_id)) : classes;
  const trialRows: EntryBlankTrialRow[] = sortedTrials.map(trial => {
    const trialClasses = classes.filter(c => c.trial_id === trial.id);
    const elements = trialClasses
      .map(c => c.element ?? c.name ?? '')
      .filter(Boolean)
      .join(' · ');
    // Banner and Headline tick one level grid for all trials, so the trial's own row
    // has to name what was entered in it.
    const enteredHere = enteredSummary(trialClasses.filter(c => enteredIds.has(c.id)));
    const judge = judges.find(j => j.trial_id === trial.id);
    const eventNumber = eventNumberLabel(trial);
    return {
      numeral: resolveNumeral(trial, allTrials.indexOf(trial)),
      dateLabel: formatTrialDate(trial.date),
      elementsLabel: enteredHere ? `Entered: ${enteredHere}` : elements || '—',
      judgeName: judge?.judgeName ?? '—',
      checked: trialClasses.some(c => enteredIds.has(c.id)),
      ...(eventNumber && { eventNumberLabel: eventNumber }),
    };
  });

  // §II — level/element grid
  // §II grid: rows (levels + continuation variants like ASCA Level C) × element columns, then
  // the special rows. Matching uses the canonical element label (`column.label`), not the
  // pluralized display label, so prefilled entries (which store the canonical `classes.element`)
  // line up; the displayed cell still uses the gridLabel.
  const grid = scentWorkGrid(sport);
  const specialElements = scentWorkSpecialElementLabels(sport);

  const levelCells: EntryBlankLevelCell[] = [];
  for (const row of grid.rows) {
    const continuationSections = grid.continuationSectionsByLevel[row.level] ?? [];
    for (const column of grid.columns) {
      const checked = entered.some(
        c =>
          c.element === column.label &&
          c.level === row.level &&
          (row.section
            ? c.section === row.section // continuation row (e.g. Level C) — match its section
            : !continuationSections.includes(c.section ?? '')) // base row — exclude those
      );
      levelCells.push({ level: row.label, element: column.gridLabel, checked });
    }
  }
  for (const special of specialElements) {
    levelCells.push({
      level: 'Other',
      element: special,
      // A special row represents the element, not a specific level (the level isn't shown on the
      // 'Other' row), so it checks whenever the entry is for that element — at ANY level. This
      // covers UKC HD's Novice/Advanced/Excellent/Master and AKC's level-less Detective, both of
      // which the old `=== 'Master'` guard missed.
      checked: entered.some(c => c.element === special),
    });
  }

  const classGrid = buildClassGrid(
    sport,
    sortedTrials.map((trial, i) => ({
      id: trial.id,
      numeral: trialRows[i]!.numeral,
      dateLabel: trialRows[i]!.dateLabel,
      eventNumberLabel: trialRows[i]!.eventNumberLabel,
      // Empty until a judge is assigned.
      judgeName: [
        ...new Set(judges.filter(j => j.trial_id === trial.id).map(j => j.judgeName)),
      ].join(', '),
    })),
    formClasses,
    enteredIds
  );

  // §I — dog.
  //
  // Identity comes from the registration held with this form's sanctioning organization.
  // No cross-organization fallback: a borrowed registration number or breed is worse than a
  // blank. A dog with no registration for the organization prints blank and raises
  // `missingRegistration` so the operator sees it before mailing.
  const dogIdentity = resolveDogIdentityForOrganization(dog?.registrations, registry.id);
  const dogProps: EntryBlankDog = {
    registeredName: dogIdentity.registeredName,
    callName: dog?.call_name ?? null,
    breed: dogIdentity.breed,
    // `variety` is a registration attribute; `dogs.color` is the legacy source
    // and is used only when the registration records no variety.
    variety: dogIdentity.variety ?? dog?.color ?? null,
    sex: dog?.sex ?? null,
    dateOfBirth: dog?.date_of_birth ?? null,
    placeOfBirth: null,
    registrationNumber: dogIdentity.registrationNumber,
    missingRegistration: dog != null && dogIdentity.registrationNumber == null,
    sire: null,
    dam: null,
    breeder: null,
    actualOwners: ownerDisplayName,
  };

  // §III — owner/handler
  //
  // juniorHandlerAge stays null. MYK9-664 (20260924231700) deliberately took
  // date-of-birth-based junior derivation out of every surface an official
  // can query on demand: a manager who could ask "is this handler a junior at
  // date X?" could edit a trial's date and bisect the handler's 18th birthday
  // in a dozen probes. `people.date_of_birth` no longer exists (moved to
  // `people_private`, readable only by the person themself or a site admin),
  // and this builder is fed from the same secretary-facing reads MYK9-664
  // closed that surface on. The one thing an official may read is the
  // boolean each entry already recorded at creation
  // (`entries.handler_is_junior`, via `recorded_entry_handler_junior_flags()`)
  // — not an age. Printing that boolean onto this specific AKC-form field
  // (labelled "(age)" on the real paper form) is left as a deliberate
  // follow-up rather than guessed at here.
  const ownerProps: EntryBlankOwner = {
    ownerName: ownerDisplayName,
    handlerName: handlerDisplayName,
    mailingAddress: ownerPerson?.address ?? null,
    city: ownerPerson?.city ?? null,
    state: ownerPerson?.state ?? null,
    zip: ownerPerson?.zip_code ?? null,
    telephone: ownerPerson?.phone ?? null,
    email: ownerPerson?.email ?? null,
    juniorHandlerAge: null,
  };

  // §IV — fees. Only what checkout charges, per class (MYK9-3386).
  const entryFee = entryFeeLine(show, formClasses);
  const total = entry?.entry_fee != null ? formatFee(entry.entry_fee) : null;
  // Only mail-in payment methods (check/money_order/online) appear on the physical blank.
  // 'paid' and other system statuses map to null (blank checkbox row on the form).
  const paymentMethod = entry?.payment_method;
  const MAIL_PAYMENT_METHODS = new Set(['check', 'money_order', 'online']);
  // MYK9-662: the show's own configured junior handler fee. It only prints here for
  // now; no path prices an entry with it yet (slice B). 'Not applicable' rather than $0.00 when unset — this
  // club has no junior discount, not a free junior entry. Same "> 0 means
  // configured" convention as the day-of-show fee elsewhere in this codebase.
  const juniorHandlerFee =
    show.junior_handler_fee != null && show.junior_handler_fee > 0
      ? formatFee(show.junior_handler_fee)
      : 'Not applicable';
  const feesProps: EntryBlankFees = {
    entryFee,
    juniorHandlerFee,
    totalAmount: total,
    paymentMethod: MAIL_PAYMENT_METHODS.has(paymentMethod ?? '')
      ? (paymentMethod as 'check' | 'money_order' | 'online')
      : null,
  };

  // §VI — mail-to
  const mailTo: EntryBlankMailTo = {
    secretaryName: secretary.name ?? null,
    poBox: secretary.poBox ?? null,
    cityStateZip: secretary.cityStateZip ?? null,
    email: secretary.email ?? null,
    emailSubject: secretary.emailSubject ?? null,
  };

  const timezone = getTrialTimezone(sortedTrials[0]);
  const closeIso = show.entry_close_date ?? null;

  return {
    clubName: club.name,
    showTitle: show.name,
    licenseLanguage: registry.licenseLanguage,
    dateRange: formatDateRange(calendarDay(show.start_date), calendarDay(show.end_date)),
    entryCloseIso: closeIso,
    timezone,
    dog: dogProps,
    trials: trialRows,
    levelCells,
    classGrid,
    registryId: registry.id,
    logoUrl: /^data:image\/(png|jpe?g);/i.test(show.logo_url ?? '') ? show.logo_url! : null,
    accentColor: show.accent_color || null,
    owner: ownerProps,
    fees: feesProps,
    agreementText: registry.exhibitorAgreement,
    mailTo,
    closeDate: closeIso ? formatCloseDate(calendarDay(closeIso)) : null,
    confirmationDate: null,
    onlineEntryUrl: null,
  };
}
