import { CLASS_STATUS, normalizeClassStatus } from '@myk9/core';
import { offeredDayOfFee } from '@/features/_shared/dayOfFee';
import { getTrialRegistry } from '@/features/registries';
import { trialJudgesLabel } from '@/utils/classJudgeDisplay';
import type { BuildEntryBlankOptions } from '@/features/heritage/entry-blank/buildEntryBlankProps';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { HandlerInfo, PaymentMethod } from '@/types/show-registration-types';
import { makeHandlerKey } from '@/types/show-registration-types';

interface ShowSource {
  id?: string;
  name: string;
  organization?: string | null;
  startDate: string;
  endDate: string;
  entryCloseDate?: string | null;
  entryCloseTime?: string | null | undefined;
  entryWindowTimeZone?: string | null | undefined;
  preEntryFee?: string | number | null;
  dayOfShowFee?: string | number | null | undefined;
  acceptsDayOfEntries?: boolean | undefined;
  juniorHandlerFee?: string | number | null | undefined;
  clubName?: string | null;
  clubEmail?: string | null;
  logoUrl?: string | null | undefined;
  accentColor?: string | null | undefined;
}

interface TrialSource {
  id: string;
  showId: string;
  trialDate: string;
  trialNumber?: string | null | undefined;
  eventNumber?: string | null | undefined;
  order?: string | null | undefined;
  registryId?: string | null | undefined;
  timezone?: string | null | undefined;
}

interface ClassSource {
  id: string;
  trialId: string;
  className?: string | null | undefined;
  element?: string | null | undefined;
  level?: string | null | undefined;
  section?: string | null | undefined;
  judge?: string | null | undefined;
  status?: string | null | undefined;
  entryFee?: number | null | undefined;
}

interface RegistrationSource {
  id: string;
  organization?: string | null | undefined;
  registrationNumber?: string | null | undefined;
  registeredName?: string | null | undefined;
  breed?: string | null | undefined;
  variety?: string | null | undefined;
  isPrimary?: boolean | null | undefined;
  createdAt?: string | null | undefined;
  status?: string | null | undefined;
}

interface OwnerSource {
  name?: string | null | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  streetAddress?: string | null | undefined;
  city?: string | null | undefined;
  state?: string | null | undefined;
  zipCode?: string | null | undefined;
}

interface DogSource {
  id: string;
  name?: string | null | undefined;
  callName?: string | null | undefined;
  ownerId?: string | null | undefined;
  ownerName?: string | null | undefined;
  /** The owner as read with the roster; an exhibitor's device has no people directory. */
  owner?: OwnerSource | null | undefined;
  color?: string | null | undefined;
  sex?: string | null | undefined;
  dateOfBirth?: string | null | undefined;
  registrations?: readonly RegistrationSource[] | null | undefined;
}

interface PersonSource {
  id: string;
  firstName?: string | null | undefined;
  lastName?: string | null | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  address?: string | null | undefined;
  streetAddress?: string | null | undefined;
  city?: string | null | undefined;
  state?: string | null | undefined;
  zipCode?: string | null | undefined;
}

export interface RegistrationEntryBlankDownload {
  /** The first entry on the blank; unique per download. */
  key: string;
  label: string;
  options: BuildEntryBlankOptions;
}

export interface UnavailableRegistrationEntryBlank {
  key: string;
  reason: string;
}

interface BuildRegistrationEntryBlankDownloadsInput {
  show: ShowSource | null | undefined;
  trials: readonly TrialSource[];
  classes: readonly ClassSource[];
  dogs: readonly DogSource[];
  people: readonly PersonSource[];
  outcomes: readonly EntrySubmissionOutcome[] | undefined;
  handlerAssignments: Readonly<Record<string, HandlerInfo>>;
  paymentMethod: PaymentMethod | undefined;
  /** MYK9-3644: classes known to have no judge. A class merely unread is left out. */
  unjudgedClassIds?: ReadonlySet<string> | undefined;
}

function parseOptionalNumber(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function entryBlankPaymentMethod(
  method: PaymentMethod | undefined
): EntryBlankProps['fees']['paymentMethod'] {
  if (method === 'check') return 'check';
  if (method === 'credit_card') return 'online';
  return null;
}

function splitDisplayName(name: string | null | undefined): {
  first_name: string | null;
  last_name: string | null;
} {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first_name: null, last_name: null };
  if (parts.length === 1) return { first_name: parts[0] ?? null, last_name: null };
  return {
    first_name: parts.slice(0, -1).join(' '),
    last_name: parts[parts.length - 1] ?? null,
  };
}

function buildPerson(
  personId: string | null | undefined,
  fallbackName: string | null | undefined,
  people: readonly PersonSource[],
  dogOwner?: OwnerSource | null
): NonNullable<BuildEntryBlankOptions['handler']> {
  const directory = people.find(candidate => candidate.id === personId);
  const contact = directory ?? dogOwner;
  const fallback = splitDisplayName(fallbackName ?? dogOwner?.name);

  return {
    first_name: directory?.firstName ?? fallback.first_name,
    last_name: directory?.lastName ?? fallback.last_name,
    email: contact?.email ?? null,
    phone: contact?.phone ?? null,
    address: contact?.streetAddress ?? directory?.address ?? null,
    city: contact?.city ?? null,
    state: contact?.state ?? null,
    zip_code: contact?.zipCode ?? null,
  };
}

/** The handler a class was assigned, when it is not the owner. */
function otherHandler(
  dogId: string,
  classId: string,
  assignments: Readonly<Record<string, HandlerInfo>>
): HandlerInfo | null {
  const assignment = assignments[makeHandlerKey(dogId, classId)];
  return assignment && !assignment.isOwner ? assignment : null;
}

function buildEntryPeople(
  dog: DogSource,
  assignment: HandlerInfo | null,
  people: readonly PersonSource[]
): Pick<BuildEntryBlankOptions, 'owner' | 'handler'> {
  const owner = buildPerson(dog.ownerId, dog.ownerName, people, dog.owner);
  if (!assignment) return { owner };
  return { owner, handler: buildPerson(assignment.handlerId, assignment.handlerName, people) };
}

function isAssignedJudge(name: string | null | undefined): name is string {
  const normalized = name?.trim().toLowerCase();
  return Boolean(normalized && normalized !== 'tbd' && normalized !== 'unknown judge');
}

/**
 * The judges of the entered classes in a trial, else every judge assigned to that trial.
 * A class with no name and not in `unjudged` is unread: a plain list of the others' judges would
 * read as covering it, so nothing is printed (MYK9-3644). A cancelled class is not counted.
 */
function trialJudgeName(
  trialId: string,
  entered: readonly ClassSource[],
  classes: readonly ClassSource[],
  unjudged: ReadonlySet<string>
): string | null {
  const inTrial = (list: readonly ClassSource[]) =>
    list.filter(
      c => c.trialId === trialId && normalizeClassStatus(c.status ?? '') !== CLASS_STATUS.CANCELLED
    );
  const namesIn = (list: readonly ClassSource[]) => [
    ...new Set(list.map(classItem => classItem.judge?.trim()).filter(isAssignedJudge)),
  ];
  // One entered class still without a judge could be anyone's, so name them all.
  const mine = inTrial(entered);
  const own = mine.every(c => isAssignedJudge(c.judge?.trim())) ? namesIn(mine) : [];
  if (own.length) return own.join(' / ');
  const all = inTrial(classes);
  const names = namesIn(all).join(' / ');
  const someUnjudged = all.some(c => unjudged.has(c.id));
  if (someUnjudged)
    return names || all.every(c => unjudged.has(c.id)) ? trialJudgesLabel(names, true) : null;
  return all.every(c => isAssignedJudge(c.judge?.trim())) ? names || null : null;
}

interface BlankGroup {
  dog: DogSource;
  registryId: string;
  handler: HandlerInfo | null;
  lines: { entryId: string; classItem: ClassSource; trial: TrialSource; feeCents: number }[];
}

/** The show facts a blank prints. */
export function toBlankShow(show: ShowSource): BuildEntryBlankOptions['show'] {
  return {
    name: show.name,
    start_date: show.startDate,
    end_date: show.endDate,
    entry_close_date: show.entryCloseDate ?? null,
    entry_close_time: show.entryCloseTime ?? null,
    entry_window_time_zone: show.entryWindowTimeZone ?? null,
    pre_entry_fee: parseOptionalNumber(show.preEntryFee),
    day_of_show_fee: offeredDayOfFee(show),
    junior_handler_fee: parseOptionalNumber(show.juniorHandlerFee),
    organization: show.organization ?? null,
    logo_url: show.logoUrl ?? null,
    accent_color: show.accentColor ?? null,
  };
}

export function toBlankTrials(
  trials: readonly Omit<TrialSource, 'showId'>[]
): BuildEntryBlankOptions['trials'] {
  return trials.map((trial, index) => ({
    id: trial.id,
    date: trial.trialDate,
    trial_number: trial.trialNumber ?? null,
    event_number: trial.eventNumber ?? null,
    display_order: parseOptionalNumber(trial.order) ?? index + 1,
    registry_id: trial.registryId ?? null,
    timezone: trial.timezone ?? null,
  }));
}

/**
 * One blank per dog, carrying every class it entered and their total (MYK9-3542). A form
 * goes to one registry and has one handler line, so a dog entered under two registries, or
 * split between handlers, gets one blank for each.
 */
export function buildRegistrationEntryBlankDownloads(
  input: BuildRegistrationEntryBlankDownloadsInput
): {
  downloads: RegistrationEntryBlankDownload[];
  unavailable: UnavailableRegistrationEntryBlank[];
} {
  const downloads: RegistrationEntryBlankDownload[] = [];
  const unavailable: UnavailableRegistrationEntryBlank[] = [];
  const currentShow = input.show;
  const unjudged = input.unjudgedClassIds ?? new Set<string>();
  const groups = new Map<string, BlankGroup>();
  // A dog with any class we cannot assemble gets no blank: a partial one would print a
  // short class list and a short total.
  const incompleteDogs = new Set<string>();

  for (const outcome of input.outcomes ?? []) {
    if (outcome.outcome !== 'created') continue;
    const dog = input.dogs.find(candidate => candidate.id === outcome.dogId);
    const classItem = input.classes.find(candidate => candidate.id === outcome.classId);
    const trial = classItem
      ? input.trials.find(candidate => candidate.id === classItem.trialId)
      : undefined;

    if (!currentShow || !dog || !classItem || !trial || !outcome.entryId) {
      if (!incompleteDogs.has(outcome.dogId)) {
        unavailable.push({
          key: outcome.dogId,
          reason: `The entry blank for ${dog?.callName || dog?.name || 'one dog'} can’t be made here because this device doesn’t have all of its class details. The entry itself was filed.`,
        });
      }
      incompleteDogs.add(outcome.dogId);
      continue;
    }

    const registryId = getTrialRegistry({ registry_id: trial.registryId ?? null }).id;
    const handler = otherHandler(dog.id, classItem.id, input.handlerAssignments);
    const handlerName = handler?.handlerName.trim().toLowerCase() ?? '';
    const groupKey = `${dog.id}|${registryId}|${handlerName}`;
    const group = groups.get(groupKey) ?? { dog, registryId, handler, lines: [] };
    group.lines.push({
      entryId: outcome.entryId,
      classItem,
      trial,
      feeCents: outcome.feeCents,
    });
    groups.set(groupKey, group);
  }

  if (!currentShow) return { downloads, unavailable };

  const showTrials = input.trials.filter(candidate => candidate.showId === currentShow.id);
  const showTrialIds = new Set(showTrials.map(candidate => candidate.id));
  const showClasses = input.classes.filter(candidate => showTrialIds.has(candidate.trialId));
  const allGroups = [...groups.values()].filter(group => !incompleteDogs.has(group.dog.id));

  for (const { dog, registryId, handler, lines } of allGroups) {
    const entered = lines.map(line => line.classItem);
    const dogGroups = allGroups.filter(group => group.dog.id === dog.id);
    const registrySuffix = new Set(dogGroups.map(group => group.registryId)).size > 1;
    const handlerSuffix = new Set(dogGroups.map(group => group.handler?.handlerName)).size > 1;
    const judges = showTrials.flatMap(showTrial => {
      const judgeName = trialJudgeName(showTrial.id, entered, showClasses, unjudged);
      return judgeName ? [{ trial_id: showTrial.id, judgeName }] : [];
    });

    downloads.push({
      key: lines[0]!.entryId,
      label: [
        dog.callName || dog.name || 'Dog',
        registrySuffix ? ` ${registryId}` : '',
        ' entry blank',
        handlerSuffix ? ` (${handler?.handlerName ?? 'owner handling'})` : '',
      ].join(''),
      options: {
        show: toBlankShow(currentShow),
        trials: toBlankTrials(showTrials),
        classes: showClasses.map(classItem => ({
          id: classItem.id,
          trial_id: classItem.trialId,
          level: classItem.level ?? null,
          element: classItem.element ?? null,
          section: classItem.section ?? null,
          name: classItem.className ?? null,
          entry_fee: classItem.entryFee ?? null,
        })),
        judges,
        club: { name: currentShow.clubName || currentShow.name },
        secretary: {
          email: currentShow.clubEmail ?? null,
        },
        entry: {
          selections: lines.map(line => ({ trial_id: line.trial.id, class_id: line.classItem.id })),
          // A Free entry owes nothing, though the server returns the class price (MYK9-1908).
          entry_fee:
            input.paymentMethod === 'waived'
              ? 0
              : lines.reduce((sum, line) => sum + line.feeCents, 0) / 100,
          payment_method: entryBlankPaymentMethod(input.paymentMethod),
        },
        dog: {
          name: dog.name ?? null,
          call_name: dog.callName ?? null,
          color: dog.color ?? null,
          sex: dog.sex ?? null,
          date_of_birth: dog.dateOfBirth ?? null,
          registrations: (dog.registrations ?? []).map(registration => ({
            id: registration.id,
            organization: registration.organization ?? null,
            registration_number: registration.registrationNumber ?? null,
            registered_name: registration.registeredName ?? null,
            breed: registration.breed ?? null,
            variety: registration.variety ?? null,
            is_primary: registration.isPrimary ?? null,
            created_at: registration.createdAt ?? null,
          })),
        },
        ...buildEntryPeople(dog, handler, input.people),
      },
    });
  }

  return { downloads, unavailable };
}
