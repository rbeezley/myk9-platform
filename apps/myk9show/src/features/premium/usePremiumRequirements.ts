import { useQuery } from '@tanstack/react-query';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isQueryCurrent } from '@/lib/queryIsCurrent';
import { isLivePremiumTrial, parseStoredClockTime, premiumRecordingFeeDates } from '@myk9/core';
import { COMMITTEE_QUERY_KEY, committeeScopeKey } from '@/components/committee/useCommittee';
import {
  getTrialRegistry,
  resolveConfiguredRegistryId,
  type RegistryId,
} from '@/features/registries';
import { useClubPremiumTemplates } from '@/hooks/queries/usePremiumTemplates';
import { useClubVenueProfiles } from '@/hooks/queries/useClubVenueProfiles';
import { profileForShow, resolveShowVenueContacts } from './venueProfileForShow';
import type { ClubPremiumTemplate, ClubVenueProfile } from '@/types/premium-types';
import { useShowOfficials } from '@/hooks/queries/useShowOfficials';
import { fetchShowClubOfficers } from '@/services/database/club-memberships/officers';
import { fetchShowCommittee, getCommittee } from '@/services/database/club-memberships/committee';
import {
  fetchShowJudgeAffiliations,
  PREMIUM_JUDGE_AFFILIATIONS_KEY,
} from '@/services/database/judges/judgeAffiliations';
import type { ShowJudgeAffiliation } from '@/services/database/judges/judgeAffiliations';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Show } from '@/types/show-types';
import type { PremiumFactId } from './premiumFacts';
import { selectPremiumTemplate } from './selectPremiumTemplate';
import { buildShowTermFacts } from './premiumAscaFacts';
import {
  missingPremiumFacts,
  requiredFactUnread,
  type PremiumRequirementFacts,
  type PremiumRequirementItem,
} from './premiumRequirements';
import { publicVenueLines } from '../../../../../supabase/functions/_shared/showPublicFacts.ts';

/** The trial fields the checks read; the replicated trial and the domain Trial both fit. */
interface RequirementTrial {
  id: string;
  name?: string | undefined;
  eventNumber?: string | undefined;
  registryId?: string | null | undefined;
  /** MYK9-2044: the date and status the recording fee is priced from. */
  trialDate?: string | undefined;
  status?: string | undefined;
  /** MYK9-2186: a soft-deleted trial is not in the premium. */
  deletedAt?: string | null | undefined;
  /** MYK9-2286: orders same-day trials the way generate-premium does (liveTrials.ts). */
  plannedStartTime?: string | null | undefined;
  /** MYK9-2286: picks the club template the premium reads (the first live trial's). */
  trialType?: string | null | undefined;
}

/** The class fields the checks read; Show Desk class rows and the Details tab's both fit. */
interface RequirementClass {
  id: string;
  trialId: string;
  name: string;
}

interface PremiumRequirementInputs {
  show: Show;
  trials: ReadonlyArray<RequirementTrial>;
  classes: ReadonlyArray<RequirementClass>;
  judges: ReadonlyArray<ShowJudgeAssignment>;
  /** MYK9-2292: each judge with the affiliation typed on them; absent means not known here. */
  judgeAffiliations?: ReadonlyArray<ShowJudgeAffiliation> | undefined;
  secretaryName: string | null;
  secretaryAddress?: string | null;
  secretaryEmail?: string | null | undefined;
  secretaryPhone?: string | null | undefined;
  chairName: string | null;
  chairAddress?: string | null;
  chairEmail?: string | null | undefined;
  chairPhone?: string | null | undefined;
  committee: string[];
  /** MYK9-2576: the club's officers; omitted when not known here. */
  officers?: ReadonlyArray<{ position: string; name: string }> | undefined;
  /** The club template the premium reads; omitted when not known, null for a club with none. */
  template?: ClubPremiumTemplate | null | undefined;
}

/** The contact keys only when a source answered; none at all leaves the contact unknown. */
const contactOf = (email: string | null | undefined, phone: string | null | undefined) =>
  email === undefined && phone === undefined ? {} : { email: email ?? null, phone: phone ?? null };

/**
 * The trial type of the first live trial in the generator's order (date, then start time as a
 * clock time, then id; generate-premium/liveTrials.ts), so the checklist reads the template
 * generate-premium will. A missing or unreadable value sorts after every real one, as there.
 */
export function firstLiveTrialType(trials: ReadonlyArray<RequirementTrial>): string | null {
  const live = trials.filter(t =>
    isLivePremiumTrial({ status: t.status ?? null, deleted_at: t.deletedAt ?? null })
  );
  const text = (a: string | undefined, b: string | undefined) =>
    a == null || b == null ? (a == null ? 1 : 0) - (b == null ? 1 : 0) : a.localeCompare(b);
  const clock = (a: RequirementTrial, b: RequirementTrial) => {
    const am = parseStoredClockTime(a.plannedStartTime);
    const bm = parseStoredClockTime(b.plannedStartTime);
    if (am === null || bm === null) return (am === null ? 1 : 0) - (bm === null ? 1 : 0);
    return am - bm;
  };
  live.sort((a, b) => text(a.trialDate, b.trialDate) || clock(a, b) || a.id.localeCompare(b.id));
  return live[0]?.trialType ?? null;
}

const positive = (raw: string | undefined) => (Number.parseFloat(raw ?? '') || 0) > 0;

/**
 * The show as the requirement checks read it, from what the Details tab already holds. These are
 * the same sources generate-premium reads, mapped to the shapes `buildPremiumFacts` prints from.
 */
export function requirementFactsFromShow(input: PremiumRequirementInputs): PremiumRequirementFacts {
  const { show } = input;
  // MYK9-2186: the premium covers live trials only, the same rule Regenerate and publish use.
  const trials = input.trials.filter(trial =>
    isLivePremiumTrial({ status: trial.status ?? null, deleted_at: trial.deletedAt ?? null })
  );
  return {
    clubName: show.clubName?.trim() || null,
    // MYK9-2635: known only (the shared rule, never the printed fallback), so a show whose venue
    // is on file in the address columns is not asked for it again.
    venue: publicVenueLines({
      location: show.location,
      venue_name: show.venueName,
      address: show.address,
      city: show.city,
      state: show.state,
      zip_code: show.zipCode,
    }).join(', '),
    startDate: show.startDate ?? '',
    // MYK9-3183: a pre-entry-only show prints no day-of fee, so a stale one is not "a fee".
    fees: {
      hasAny:
        positive(show.preEntryFee) ||
        (show.acceptsDayOfEntries !== false && positive(show.dayOfShowFee)),
    },
    entry: {
      opens: show.entryOpenDate?.trim() || null,
      closes: show.entryCloseDate?.trim() || null,
    },
    secretary: {
      name: input.secretaryName,
      mailingAddress: input.secretaryAddress ?? null,
      ...contactOf(input.secretaryEmail, input.secretaryPhone),
    },
    chair: input.chairName
      ? {
          name: input.chairName,
          mailingAddress: input.chairAddress ?? null,
          ...contactOf(input.chairEmail, input.chairPhone),
        }
      : null,
    ...(input.template === undefined
      ? {}
      : {
          template: {
            vetClinic: input.template?.vetClinicName
              ? {
                  name: input.template.vetClinicName,
                  phone: input.template.vetClinicPhone ?? '',
                  address: input.template.vetClinicAddress ?? '',
                }
              : null,
            accommodationCount: input.template?.accommodations.length ?? 0,
            awardsDescription: input.template?.awardsDescription ?? null,
            limitedMobilityNotes: input.template?.limitedMobilityNotes ?? null,
          },
        }),
    committee: input.committee,
    ...(input.officers && { officers: input.officers }),
    showTerms: buildShowTermFacts(show),
    ...(input.judgeAffiliations && { judgeAffiliations: input.judgeAffiliations }),
    recordingFeeDates: premiumRecordingFeeDates(
      trials.map(trial => ({ date: trial.trialDate ?? null, status: trial.status ?? null })),
      show.startDate
    ),
    trials: trials.map(trial => {
      const trialClasses = input.classes.filter(cls => cls.trialId === trial.id);
      const classIds = new Set(trialClasses.map(cls => cls.id));
      return {
        id: trial.id,
        name: trial.name ?? '',
        eventNumber: trial.eventNumber ?? null,
        classLabels: trialClasses.map(cls => cls.name),
        // As the premium lists them (judgesForTrial): a judge assigned to one of the trial's
        // classes, or on the show roster with no class assignment yet, who counts for every trial.
        judges: input.judges.filter(j =>
          j.assignedClasses?.length
            ? j.assignedClasses.some(id => classIds.has(id))
            : j.hasShowLevelAssignment === true
        ),
      };
    }),
  };
}

export interface PremiumRequirements {
  /** Required facts still empty. [] until every source has answered. */
  items: PremiumRequirementItem[];
  /** The registry the premium is checked against. */
  registry: RegistryId | null;
  /** True while a source is still being read (items is [] then, which is not "nothing missing"). */
  loading?: boolean;
  /** A source behind a required fact failed, so its facts are left out: the list is a floor. */
  incomplete?: boolean;
}

/** The facts read from the show's officials (secretary and chair). */
const OFFICIAL_FACTS: readonly PremiumFactId[] = [
  'secretary',
  'chair',
  'secretaryAddress',
  'chairAddress',
  'secretaryContact',
  'chairContact',
];

/** The template with its vet and hotels replaced by the show's venue profile where it has them. */
function withVenueContacts(
  template: ClubPremiumTemplate | null,
  profile: ClubVenueProfile | null
): ClubPremiumTemplate | null {
  if (!profile) return template;
  const { vetClinic, accommodations } = resolveShowVenueContacts(template, profile);
  const base = template ?? ({ accommodations: [] } as unknown as ClubPremiumTemplate);
  return {
    ...base,
    vetClinicName: vetClinic?.name ?? null,
    vetClinicAddress: vetClinic?.address ?? null,
    vetClinicPhone: vetClinic?.phone ?? null,
    accommodations: accommodations as ClubPremiumTemplate['accommodations'],
  };
}

const personName = (p: { firstName: string; lastName: string } | undefined) =>
  p ? `${p.firstName} ${p.lastName}`.trim() || null : null;

/** The checklist for the Details tab: the show's own data plus officials and the committee. */
export function usePremiumRequirements(
  show: Show,
  trials: ReadonlyArray<RequirementTrial>,
  classes: ReadonlyArray<RequirementClass>,
  /** The show's judge roster, or null where the caller does not hold it (judges are not checked). */
  judges: ReadonlyArray<ShowJudgeAssignment> | null,
  enabled: boolean
): PremiumRequirements {
  // The trial's registry, else the show's own organization. A registry the app has no rules for
  // (so no AKC default) has nothing to require.
  const registry: RegistryId | null = trials[0]
    ? getTrialRegistry(trials[0]).id
    : resolveConfiguredRegistryId(show.organization);
  const isOnline = useIsOnline();
  const officials = useShowOfficials(enabled ? show.id : undefined);
  // The same query the Personnel tab's committee editor runs, so an edit there refreshes this.
  const committee = useQuery({
    queryKey: [COMMITTEE_QUERY_KEY, 'effective', show.id],
    queryFn: async () => {
      const names = await fetchShowCommittee(show.id);
      if (!names) throw new Error('Could not read the committee');
      return names;
    },
    enabled,
  });
  // MYK9-2576: AKC Ch. 3 §15. The same read the premium PDF and the public page use; null on a
  // failed read, which is "could not load", never "no officers".
  const officers = useQuery({
    // Starts with the key the club's Members tab invalidates on an officer add or remove.
    queryKey: ['club-officers', show.clubId ?? '', 'premium-checklist', show.id],
    queryFn: async () => {
      const rows = await fetchShowClubOfficers(show.id);
      if (!rows) throw new Error('Could not read the club officers');
      return rows;
    },
    // Only AKC asks for officers, so no other registry waits on this read.
    enabled: enabled && registry === 'AKC',
  });
  // MYK9-2286: only ASCA reads the club template's facts, so only an ASCA show loads them.
  const templates = useClubPremiumTemplates(
    enabled && registry === 'ASCA' ? (show.clubId ?? '') : ''
  );
  // MYK9-3128: the vet and hotels come from the show's venue profile where it has them.
  const venueProfiles = useClubVenueProfiles(
    enabled && registry === 'ASCA' ? (show.clubId ?? '') : ''
  );
  // MYK9-2292: ASCA §1.5.7. The affiliation is typed on each judge's person record, which the
  // device's judge roster does not carry, so it is read (online) only where the roster is held.
  const affiliations = useQuery({
    queryKey: [PREMIUM_JUDGE_AFFILIATIONS_KEY, show.id],
    queryFn: () => fetchShowJudgeAffiliations(show.id),
    enabled: enabled && registry === 'ASCA' && judges !== null,
  });
  // Whether the show has replaced the club's committee; decides which list "Fix it" opens.
  const ownCommittee = useQuery({
    queryKey: committeeScopeKey({ kind: 'show', showId: show.id }),
    queryFn: () => getCommittee({ kind: 'show', showId: show.id }),
    enabled,
  });

  // Hold the list until the officials and committee answer, so it does not grow under the reader.
  if (!enabled || !registry) return { items: [], registry };
  if (
    officials.isLoading ||
    committee.isLoading ||
    officers.isLoading ||
    templates.isLoading ||
    venueProfiles.isLoading ||
    affiliations.isLoading
  ) {
    return { items: [], registry, loading: true };
  }

  // A source that has not answered is left out, never reported as empty.
  const unavailable = new Set<PremiumFactId>();
  if (!officials.data) {
    for (const id of OFFICIAL_FACTS) unavailable.add(id);
  }
  if (!templates.data) unavailable.add('awards');
  if (!templates.data || venueProfiles.isError) {
    unavailable.add('vetClinic');
    unavailable.add('accommodations');
  }
  if (!committee.data) unavailable.add('committee');
  if (!officers.data) unavailable.add('officers');
  if (!judges) unavailable.add('judges');
  if (!judges || !affiliations.data) unavailable.add('judgeAffiliation');

  // MYK9-3285: a cached answer left after a failed or offline re-read is still used for the list,
  // but the list is then a floor, never "nothing missing" (the one rule, src/lib/queryIsCurrent).
  const uncertain = new Set(unavailable);
  const notCurrent = (query: Parameters<typeof isQueryCurrent>[0]) =>
    !isQueryCurrent(query, isOnline);
  if (notCurrent(officials)) {
    for (const id of OFFICIAL_FACTS) uncertain.add(id);
  }
  if (notCurrent(committee)) uncertain.add('committee');
  if (registry === 'AKC' && notCurrent(officers)) uncertain.add('officers');
  if (registry === 'ASCA') {
    if (notCurrent(templates)) uncertain.add('awards');
    if (notCurrent(templates) || notCurrent(venueProfiles)) {
      uncertain.add('vetClinic');
      uncertain.add('accommodations');
    }
    if (judges && notCurrent(affiliations)) uncertain.add('judgeAffiliation');
  }

  const facts = requirementFactsFromShow({
    show,
    trials,
    classes,
    judges: judges ?? [],
    judgeAffiliations: affiliations.data,
    secretaryName: personName(officials.data?.secretaries[0]),
    secretaryAddress: officials.data?.secretaries[0]?.mailingAddress ?? null,
    chairName: personName(officials.data?.chairmen[0]),
    chairAddress: officials.data?.chairmen[0]?.mailingAddress ?? null,
    secretaryEmail: officials.data?.secretaries[0]?.email,
    secretaryPhone: officials.data?.secretaries[0]?.phone,
    chairEmail: officials.data?.chairmen[0]?.email,
    chairPhone: officials.data?.chairmen[0]?.phone,
    committee: committee.data ?? [],
    officers: officers.data,
    // The template the premium would read: the first live trial's type, else the default.
    template: templates.data
      ? withVenueContacts(
          selectPremiumTemplate(templates.data, firstLiveTrialType(trials)),
          profileForShow(venueProfiles.data ?? [], show)
        )
      : undefined,
  });
  return {
    items: missingPremiumFacts(
      facts,
      registry,
      {
        showId: show.id,
        clubId: show.clubId || null,
        committeeSource: ownCommittee.data?.length ? 'show' : 'club',
      },
      unavailable
    ),
    registry,
    incomplete: requiredFactUnread(registry, uncertain),
  };
}
