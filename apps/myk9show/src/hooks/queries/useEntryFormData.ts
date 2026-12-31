import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { cacheStrategies } from '@/lib/queryClient';
import { readinessOf, type ReadinessQuery } from './reportReadiness';
import { useTrialOfficials } from './useTrialOfficials';
import type { UKCTrialReportOfficial } from '@/lib/reports/types';
import { groupEntriesByDog, isActiveGridEntry } from '@/lib/reports/entryFormUtils';
import {
  resolveDogIdentityForOrganization,
  type DogRegistrationLike,
} from '@/features/dogs/identity';
import {
  readExperienceSnapshot,
  type ShowExperienceSnapshot,
} from '@/features/experience/experienceSnapshot';
import {
  loadPersonPrivateDetails,
  type PersonPrivateDetails,
} from '@/services/database/users/personPrivate';
import { projectHandlerIdentity } from '@/features/registries/handlerIdentity';
import { resolveClassSection } from '@/services/entryDisplay/entryDisplaySelectors';
import type {
  EntryFormDog,
  EntryFormSecretary,
  EntryFormTrial,
  EntryFormClass,
  EntryFormEntry,
  EntryFormRegistration,
  EntryFormPerson,
} from '@/lib/reports/entryFormTypes';

function formatPersonName(person: {
  first_name?: string | null;
  last_name?: string | null;
}): string {
  return `${person.first_name ?? ''} ${person.last_name ?? ''}`.trim();
}

function toEntryFormSecretary(
  official: UKCTrialReportOfficial | null | undefined
): EntryFormSecretary | null {
  if (!official) return null;
  const { name, streetAddress, city, state, zipCode } = official;
  return { name, streetAddress, city, state, zipCode };
}

/** The private row RLS let this caller read for `person`, if any (MYK9-664). */
function privateDetailsFor(
  byPersonId: Map<string, PersonPrivateDetails>,
  person: { id?: string | null } | null | undefined
): PersonPrivateDetails | undefined {
  return person?.id ? byPersonId.get(person.id) : undefined;
}

/**
 * MYK9-721: these reads are online-only PostgREST (there is no entry-form
 * replica), and they used to discard `error`. Offline or on a failed request
 * every one of them returned `data: null`, which assembled into a VALID, EMPTY
 * entry form -- a blank page with nothing to say it was blank because the
 * question was never answered. The reads the form is built from now throw, so
 * the failure surfaces as `isError`. Registrations, pedigree and people stay
 * ancillary: a failure there leaves a field blank, not the form.
 */
function throwIfUnread(error: unknown): void {
  if (error) throw error;
}

export interface UseEntryFormDataOptions {
  showId: string;
  trialId?: string | undefined;
  dogId?: string | undefined;
  preferredRegistrationOrganization?: string | undefined;
  enabled?: boolean | undefined;
  /** Read the show Secretary, for the forms that print them. */
  withSecretary?: boolean | undefined;
}

export interface UseEntryFormDataResult {
  dogs: EntryFormDog[];
  secretary: EntryFormSecretary | null;
  /** The Secretary read, kept apart from the form's own: only some forms print them. */
  secretaryRead: ReadinessQuery;
  /** Not yet read, being re-read, or failed: a form printing now could be wrong. */
  secretaryUnread: boolean;
  trials: EntryFormTrial[];
  classes: EntryFormClass[];
  show: {
    experienceIsPublished?: boolean;
    experiencePublishedContent?: ShowExperienceSnapshot | null;
  } | null;
  isLoading: boolean;
  isError: boolean;
  /** For the Reports page's one readiness rule (`resolveReportReadiness`). */
  readiness: ReadinessQuery;
}

/**
 * MYK9-3828: `alert_behavior` arrives with migration 20261231031700. A database without it
 * answers 42703, and the form then prints without the alert instead of failing.
 */
async function fetchFormDogs(dogIds: string[]) {
  const withAlert = await supabase
    .from('dogs')
    .select('id, call_name, sex, date_of_birth, owner_id, breeder_id, alert_behavior')
    .in('id', dogIds);
  if (withAlert.error?.code !== '42703') return withAlert;
  const without = await supabase
    .from('dogs')
    .select('id, call_name, sex, date_of_birth, owner_id, breeder_id')
    .in('id', dogIds);
  return { ...without, data: without.data?.map(d => ({ ...d, alert_behavior: null })) ?? null };
}

async function fetchEntryFormData(
  showId: string,
  trialId?: string,
  dogId?: string,
  preferredRegistrationOrganization = 'AKC'
): Promise<{
  dogs: EntryFormDog[];
  trials: EntryFormTrial[];
  classes: EntryFormClass[];
  show: {
    experienceIsPublished?: boolean;
    experiencePublishedContent?: ShowExperienceSnapshot | null;
  } | null;
}> {
  const { data: showRaw, error: showError } = await supabase
    .from('shows')
    .select('experience_is_published, experience_published_content')
    .eq('id', showId)
    .maybeSingle();
  throwIfUnread(showError);

  const show = showRaw
    ? {
        experienceIsPublished: Boolean(
          (showRaw as unknown as Record<string, unknown>).experience_is_published
        ),
        experiencePublishedContent: readExperienceSnapshot(
          (showRaw as unknown as Record<string, unknown>).experience_published_content
        ),
      }
    : null;

  // 1. Fetch trials
  const { data: trialsRaw, error: trialsError } = await supabase
    .from('trials')
    .select('id, name, date, trial_number')
    .eq('show_id', showId)
    .order('date')
    .order('trial_number');
  throwIfUnread(trialsError);

  const trials: EntryFormTrial[] = (trialsRaw ?? [])
    .map(t => ({
      id: t.id,
      date: t.date ?? '',
      name: t.name,
      trialNumber: t.trial_number ?? '',
    }))
    // MYK9-282: `.order('trial_number')` is lexicographic on a text column, so
    // "Trial 10" lands before "Trial 2" among trials sharing a date. Date stays
    // primary; the tiebreak is numeric-aware.
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.trialNumber.localeCompare(b.trialNumber, undefined, { numeric: true })
    );

  const trialIds = trialId ? [trialId] : trials.map(t => t.id);

  // 2. Fetch classes
  const { data: classesRaw, error: classesError } = await supabase
    .from('classes')
    .select('id, trial_id, element, level, section')
    .in('trial_id', trialIds);
  throwIfUnread(classesError);

  const classes: EntryFormClass[] = (classesRaw ?? []).map(c => ({
    id: c.id,
    trialId: c.trial_id,
    element: c.element ?? '',
    level: c.level ?? '',
    section: resolveClassSection(c.section) || null,
  }));

  // 3. Fetch entries
  let entriesQuery = supabase
    .from('entries')
    // MYK9-570: `handler_id` resolves the handler to a person, which is the only
    // way to reach their date of birth and AKC Junior Handler number. The
    // denormalized `handler` text stays the printed NAME.
    // MYK9-845: `entry_status` lets the UKC grid skip withdrawn/scratched/moved entries.
    .select(
      'id, dog_id, class_id, trial_id, armband, handler, handler_id, submitted_at, entry_status, check_in_status'
    )
    .eq('show_id', showId)
    .is('deleted_at', null);

  if (trialId) entriesQuery = entriesQuery.eq('trial_id', trialId);
  if (dogId) entriesQuery = entriesQuery.eq('dog_id', dogId);

  const { data: entriesRaw, error: entriesError } = await entriesQuery;
  throwIfUnread(entriesError);

  if (!entriesRaw || entriesRaw.length === 0) {
    return { dogs: [], trials, classes, show };
  }

  const classMap = new Map(classes.map(c => [c.id, c]));

  const allEntries: (EntryFormEntry & { dogId: string })[] = (entriesRaw ?? []).map(e => {
    const cls = classMap.get(e.class_id ?? '');
    return {
      id: e.id,
      dogId: e.dog_id ?? '',
      trialId: e.trial_id ?? '',
      classId: e.class_id ?? '',
      element: cls?.element ?? '',
      level: cls?.level ?? '',
      section: cls?.section ?? null,
      armband: e.armband != null ? Number(e.armband) : null,
      handler: e.handler,
      handlerId: e.handler_id ?? null,
      submittedAt: e.submitted_at,
      entryStatus: e.entry_status ?? null,
      checkInStatus: e.check_in_status ?? null,
    };
  });

  const entriesByDog = groupEntriesByDog(allEntries);
  const dogIds = [...entriesByDog.keys()].filter(Boolean);

  // 4. Fetch dogs, registrations, pedigree in parallel
  const [{ data: dogsRaw, error: dogsError }, { data: regsRaw }, { data: pedigreeRaw }] =
    await Promise.all([
      fetchFormDogs(dogIds),
      supabase
        .from('dog_registrations')
        // `id` and `created_at` are the resolver's tiebreak fields: a dog may hold
        // both an `AKC` and an `AKC (American Kennel Club)` row (the UNIQUE
        // constraint is exact-string), and both normalize to AKC. Without them the
        // comparator ties and the printed number could vary between runs.
        .select(
          'dog_id, id, created_at, registered_name, registration_number, organization, variety, breed'
        )
        .in('dog_id', dogIds),
      supabase
        .from('pedigree_ancestors')
        .select('dog_id, position, registered_name')
        .in('dog_id', dogIds)
        .in('position', ['sire', 'dam']),
    ]);

  throwIfUnread(dogsError);

  // 5. Fetch people (owners + breeders)
  const ownerIds = new Set<string>();
  const breederIds = new Set<string>();
  for (const dog of dogsRaw ?? []) {
    if (dog.owner_id) ownerIds.add(dog.owner_id);
    if (dog.breeder_id) breederIds.add(dog.breeder_id);
  }
  // MYK9-570: handlers too — their date of birth drives the junior handler
  // number on the AKC entry form, and a handler is frequently not the owner.
  const handlerIds = new Set<string>();
  for (const entry of allEntries) {
    if (entry.handlerId) handlerIds.add(entry.handlerId);
  }
  const allPersonIds = [...new Set([...ownerIds, ...breederIds, ...handlerIds])].filter(Boolean);

  const [{ data: personsRaw }, privateByPersonId] = await Promise.all([
    supabase
      .from('people')
      .select('id, first_name, last_name, street_address, city, state, zip_code, phone, email')
      .in('id', allPersonIds),
    // MYK9-664: a handler's date of birth and junior number are readable only by
    // the handler themself and site admins. For anyone else (a secretary
    // printing the show's forms) RLS returns no row, so the junior number is
    // simply not printed. A failed read degrades the same way.
    loadPersonPrivateDetails(allPersonIds).catch(() => new Map<string, PersonPrivateDetails>()),
  ]);

  const personMap = new Map((personsRaw ?? []).map(p => [p.id, p]));

  // Index pedigree
  const pedigreeMap = new Map<string, { sire: string | null; dam: string | null }>();
  for (const p of pedigreeRaw ?? []) {
    const existing = pedigreeMap.get(p.dog_id) ?? { sire: null, dam: null };
    if (p.position === 'sire') existing.sire = p.registered_name;
    if (p.position === 'dam') existing.dam = p.registered_name;
    pedigreeMap.set(p.dog_id, existing);
  }

  // Index registrations by dog. Selection is deliberately NOT done here: this
  // hook feeds organization-scoped paperwork (AKC scent work entry/transfer
  // forms, UKC nosework entry/change forms), so the registration is resolved
  // strictly against `preferredRegistrationOrganization` below, with **no
  // cross-organization fallback**. Printing a UKC number or a UKC breed on an
  // AKC form is worse than leaving the field blank.
  const regsByDog = new Map<string, DogRegistrationLike[]>();
  for (const r of regsRaw ?? []) {
    const list = regsByDog.get(r.dog_id) ?? [];
    list.push(r as DogRegistrationLike);
    regsByDog.set(r.dog_id, list);
  }

  // 6. Assemble EntryFormDog[] with all joined data
  const dogs: EntryFormDog[] = [];
  for (const dog of dogsRaw ?? []) {
    const dogEntries = entriesByDog.get(dog.id) ?? [];
    if (dogEntries.length === 0) continue;

    const ownerRaw = dog.owner_id ? personMap.get(dog.owner_id) : null;
    const owner: EntryFormPerson = ownerRaw
      ? {
          firstName: ownerRaw.first_name,
          lastName: ownerRaw.last_name,
          streetAddress: ownerRaw.street_address,
          city: ownerRaw.city,
          state: ownerRaw.state,
          zipCode: ownerRaw.zip_code,
          phone: ownerRaw.phone,
          email: ownerRaw.email,
        }
      : {
          firstName: null,
          lastName: null,
          streetAddress: null,
          city: null,
          state: null,
          zipCode: null,
          phone: null,
          email: null,
        };

    const breederRaw = dog.breeder_id ? personMap.get(dog.breeder_id) : null;
    const breederName = breederRaw ? formatPersonName(breederRaw) : null;

    const pedigree = pedigreeMap.get(dog.id);
    // Breed, registered name, variety and number all belong to the registration
    // with this organization — never to the dog record, and never borrowed from
    // another organization's registration.
    const identity = resolveDogIdentityForOrganization(
      regsByDog.get(dog.id),
      preferredRegistrationOrganization
    );
    const reg: EntryFormRegistration | null =
      identity.registrationNumber != null
        ? {
            registeredName: identity.registeredName,
            registrationNumber: identity.registrationNumber,
            organization: identity.organization ?? preferredRegistrationOrganization,
            variety: identity.variety,
          }
        : null;

    const ownerFullName = formatPersonName({
      first_name: owner.firstName,
      last_name: owner.lastName,
    });
    // Keep identity tied to one entry: never borrow a handler_id from a sibling
    // entry for this dog. Prefer an explicit non-owner name as before, then an
    // ID-only assignment. Owner fallback is projected only when no identity is
    // assigned on any entry.
    // MYK9-2721: a withdrawn, pulled or moved entry is not on the form, so its handler, armband
    // and agreement date are not either; fall back to every row only when none is live.
    const liveEntries = dogEntries.filter(isActiveGridEntry);
    const formEntries = liveEntries.length > 0 ? liveEntries : dogEntries;
    const handlerEntry =
      formEntries.find(e => e.handler?.trim() && e.handler.trim() !== ownerFullName) ??
      formEntries.find(e => e.handlerId?.trim());
    const handlerIdentity = projectHandlerIdentity({
      assignedHandlerName: handlerEntry?.handler,
      assignedHandlerId: handlerEntry?.handlerId,
      assignedHandlerPerson: handlerEntry?.handlerId
        ? (personMap.get(handlerEntry.handlerId) ?? null)
        : null,
      ownerPerson: ownerRaw ?? null,
    });
    // The form has a separate owner block, so omit the handler field when the
    // projected identity is the owner. An unresolved assigned ID remains null
    // instead of silently substituting the owner.
    const handler =
      handlerIdentity.name && handlerIdentity.name !== ownerFullName ? handlerIdentity.name : null;
    const handlerRaw = handlerIdentity.person;
    const handlerPrivate = privateDetailsFor(privateByPersonId, handlerRaw);

    const armband = formEntries.find(e => e.armband != null)?.armband ?? null;
    const agreementDate = formEntries.find(e => e.submittedAt)?.submittedAt ?? null;

    dogs.push({
      dogId: dog.id,
      callName: dog.call_name ?? '',
      breed: identity.breed ?? '',
      sex: dog.sex,
      dateOfBirth: dog.date_of_birth,
      alertBehavior: dog.alert_behavior,
      registration: reg,
      breeder: breederName || null,
      sire: pedigree?.sire ?? null,
      dam: pedigree?.dam ?? null,
      owner,
      handler,
      handlerDateOfBirth: handlerPrivate?.dateOfBirth ?? null,
      handlerJuniorHandlerNumbers: handlerPrivate?.juniorHandlerNumbers,
      armband,
      entries: dogEntries,
      agreementDate,
    });
  }

  return { dogs, trials, classes, show };
}

export function useEntryFormData({
  enabled = true,
  showId,
  trialId,
  dogId,
  preferredRegistrationOrganization,
  withSecretary = false,
}: UseEntryFormDataOptions): UseEntryFormDataResult {
  const query = useQuery({
    queryKey: [
      'entry-form-data',
      showId,
      trialId ?? 'all',
      dogId ?? 'all',
      preferredRegistrationOrganization ?? 'AKC',
    ],
    queryFn: () =>
      fetchEntryFormData(showId, trialId, dogId, preferredRegistrationOrganization ?? 'AKC'),
    enabled: enabled && !!showId,
    ...cacheStrategies.moderate,
    // Deliberately the default 'online' mode: these are network reads with no
    // replica behind them, so offline they PAUSE rather than fail. A paused
    // read with no rows reads as `unavailable` (Print blocked, offline copy);
    // a paused refetch over settled rows stays printable.
  });

  // MYK9-3572: the reports' officials read, so an officials save refreshes the
  // Secretary here too and a failed read is an error rather than "no Secretary".
  const officials = useTrialOfficials(showId, enabled && withSecretary);
  const secretaryRead = readinessOf(officials);

  return {
    dogs: query.data?.dogs ?? [],
    // A failed re-read keeps the last rows, which may name the old Secretary.
    secretary: officials.isError ? null : toEntryFormSecretary(officials.data?.secretary),
    secretaryRead,
    secretaryUnread:
      !secretaryRead.hasData || secretaryRead.isError || secretaryRead.fetchStatus === 'fetching',
    trials: query.data?.trials ?? [],
    classes: query.data?.classes ?? [],
    show: query.data?.show ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    readiness: readinessOf(query),
  };
}
