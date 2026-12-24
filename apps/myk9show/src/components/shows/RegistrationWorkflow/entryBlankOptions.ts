import { offeredDayOfFee } from '@/features/_shared/dayOfFee';
import { getTrialRegistry } from '@/features/registries';
import type { BuildEntryBlankOptions } from '@/features/heritage/entry-blank/buildEntryBlankProps';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { HandlerInfo, PaymentMethod } from '@/types/show-registration-types';
import { makeHandlerKey } from '@/types/show-registration-types';

interface ShowSource {
  id: string;
  name: string;
  organization?: string | null;
  startDate: string;
  endDate: string;
  entryCloseDate?: string | null;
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

interface DogSource {
  id: string;
  name?: string | null | undefined;
  callName?: string | null | undefined;
  ownerId?: string | null | undefined;
  ownerName?: string | null | undefined;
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

function displayClassName(classItem: ClassSource): string {
  const parts = [classItem.element, classItem.level, classItem.section].filter(Boolean);
  return classItem.className || parts.join(' ') || 'Entry';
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
  people: readonly PersonSource[]
): NonNullable<BuildEntryBlankOptions['handler']> {
  const person = people.find(candidate => candidate.id === personId);
  const fallback = splitDisplayName(fallbackName);

  return {
    first_name: person?.firstName ?? fallback.first_name,
    last_name: person?.lastName ?? fallback.last_name,
    email: person?.email ?? null,
    phone: person?.phone ?? null,
    address: person?.streetAddress ?? person?.address ?? null,
    city: person?.city ?? null,
    state: person?.state ?? null,
    zip_code: person?.zipCode ?? null,
  };
}

/**
 * The owner, plus whoever handles. One blank covers several classes, so when the handlers
 * differ the handler line names each with their classes.
 */
function buildEntryPeople(
  dog: DogSource,
  classes: readonly ClassSource[],
  people: readonly PersonSource[],
  assignments: Readonly<Record<string, HandlerInfo>>
): Pick<BuildEntryBlankOptions, 'owner' | 'handler'> {
  const owner = buildPerson(dog.ownerId, dog.ownerName, people);
  const handled = classes.map(classItem => {
    const assignment = assignments[makeHandlerKey(dog.id, classItem.id)];
    const handler =
      assignment && !assignment.isOwner
        ? buildPerson(assignment.handlerId, assignment.handlerName, people)
        : null;
    return { classItem, handler };
  });
  const nameOf = (person: typeof owner | null) =>
    person ? [person.first_name, person.last_name].filter(Boolean).join(' ') : 'Owner';
  const names = [...new Set(handled.map(item => nameOf(item.handler)))];
  const first = handled[0]?.handler;

  if (names.length === 1) return first ? { owner, handler: first } : { owner };

  const label = names
    .map(name => {
      const theirs = handled.filter(item => nameOf(item.handler) === name);
      return `${name} (${theirs.map(item => displayClassName(item.classItem)).join(', ')})`;
    })
    .join('; ');
  return { owner, handler: { first_name: label } };
}

function isAssignedJudge(name: string | null | undefined): name is string {
  const normalized = name?.trim().toLowerCase();
  return Boolean(normalized && normalized !== 'tbd' && normalized !== 'unknown judge');
}

/** The judges of the entered classes in a trial, else every judge assigned to that trial. */
function trialJudgeName(
  trialId: string,
  entered: readonly ClassSource[],
  classes: readonly ClassSource[]
): string | null {
  const namesIn = (list: readonly ClassSource[]) => [
    ...new Set(
      list
        .filter(classItem => classItem.trialId === trialId)
        .map(classItem => classItem.judge?.trim())
        .filter(isAssignedJudge)
    ),
  ];
  const own = namesIn(entered);
  return (own.length ? own : namesIn(classes)).join(' / ') || null;
}

interface BlankGroup {
  dog: DogSource;
  registryId: string;
  lines: { entryId: string; classItem: ClassSource; trial: TrialSource; feeCents: number }[];
}

/**
 * One blank per dog, carrying every class it entered and their total (MYK9-3542). A form
 * goes to one registry, so a dog entered under two gets one blank for each.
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
          reason: `We could not assemble the entry blank for ${dog?.callName || dog?.name || 'one dog'}.`,
        });
      }
      incompleteDogs.add(outcome.dogId);
      continue;
    }

    const registryId = getTrialRegistry({ registry_id: trial.registryId ?? null }).id;
    const groupKey = `${dog.id}|${registryId}`;
    const group = groups.get(groupKey) ?? { dog, registryId, lines: [] };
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

  for (const { dog, registryId, lines } of allGroups) {
    const entered = lines.map(line => line.classItem);
    const twoRegistries = allGroups.filter(group => group.dog.id === dog.id).length > 1;
    const judges = showTrials.flatMap(showTrial => {
      const judgeName = trialJudgeName(showTrial.id, entered, showClasses);
      return judgeName ? [{ trial_id: showTrial.id, judgeName }] : [];
    });

    downloads.push({
      key: lines[0]!.entryId,
      label: `${dog.callName || dog.name || 'Dog'}${twoRegistries ? ` ${registryId}` : ''} entry blank`,
      options: {
        show: {
          name: currentShow.name,
          start_date: currentShow.startDate,
          end_date: currentShow.endDate,
          entry_close_date: currentShow.entryCloseDate ?? null,
          pre_entry_fee: parseOptionalNumber(currentShow.preEntryFee),
          day_of_show_fee: offeredDayOfFee(currentShow),
          junior_handler_fee: parseOptionalNumber(currentShow.juniorHandlerFee),
          organization: currentShow.organization ?? null,
          logo_url: currentShow.logoUrl ?? null,
          accent_color: currentShow.accentColor ?? null,
        },
        trials: showTrials.map((showTrial, index) => ({
          id: showTrial.id,
          date: showTrial.trialDate,
          trial_number: showTrial.trialNumber ?? null,
          event_number: showTrial.eventNumber ?? null,
          display_order: parseOptionalNumber(showTrial.order) ?? index + 1,
          registry_id: showTrial.registryId ?? null,
          timezone: showTrial.timezone ?? null,
        })),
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
          entry_fee: lines.reduce((sum, line) => sum + line.feeCents, 0) / 100,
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
        ...buildEntryPeople(dog, entered, input.people, input.handlerAssignments),
      },
    });
  }

  return { downloads, unavailable };
}
