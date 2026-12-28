import { isAfter } from 'date-fns';
import { getAllPeopleSorted, filterPeopleByName } from '@/lib/people-utils';
import type { Club } from '@/types/club-types';
import { UserRole } from '@/types/auth-types';
import type { User } from '@/types/user-types';
import type { ResolvedJudge } from './ShowDetailsStep.types';
import {
  isPersonQualifiedForOrganization,
  judgeMatchesSearch,
} from '@/features/judges/qualifiedJudges';
import { resolveConfiguredRegistryId } from '@/features/registries';
import {
  entryOrderZone,
  entryPick,
  entryPicksOutOfOrder,
} from '@/features/_shared/entryWindowPick';

export type OrganizationEditMode = 'create' | 'clone' | 'add-trials' | 'add-classes';

export function canChangeShowOrganization(input: {
  mode: OrganizationEditMode;
  selectedClassCount: number;
}): boolean {
  if (input.mode === 'add-trials' || input.mode === 'add-classes') return false;
  return input.selectedClassCount === 0;
}

// Re-export shared people utilities for backward compatibility
export { getAllPeopleSorted, filterPeopleByName, getPersonName } from '@/lib/people-utils';

/**
 * Filter clubs by a search term (matches name, email, or city/state).
 */
export function filterClubs(clubs: Club[], searchTerm: string): Club[] {
  if (!searchTerm.trim()) return clubs;
  const term = searchTerm.toLowerCase();
  return clubs.filter(
    club =>
      club.name.toLowerCase().includes(term) ||
      club.email.toLowerCase().includes(term) ||
      `${club.address.city}, ${club.address.state}`.toLowerCase().includes(term)
  );
}

/** A judge's number and the organization that issued it. */
export interface JudgeCredential {
  organization: string;
  number: string;
}

/**
 * The judge number to show for a show. On a show with a configured registry
 * (AKC/UKC/ASCA) it is the number from the qualification issued by THAT
 * registry, or null: another organization's number is never shown as if it
 * applied (MYK9-832). With no registry the person-level number is returned with
 * the first qualification's organization, as before.
 */
export function judgeCredentialForShow(
  person: User | undefined,
  showOrganization: string | null | undefined
): JudgeCredential | null {
  const info = person?.judgeInfo;
  if (!info) return null;
  const registryId = resolveConfiguredRegistryId(showOrganization);
  if (!registryId) {
    return info.judgeNumber
      ? { organization: info.qualifications[0]?.organization ?? '', number: info.judgeNumber }
      : null;
  }
  const match = info.qualifications.find(
    q => q.organization.toUpperCase() === registryId && q.judgeNumber?.trim()
  );
  return match ? { organization: registryId, number: match.judgeNumber.trim() } : null;
}

/**
 * Resolve selected judge IDs to display records.
 */
export function resolveSelectedJudges(
  judgeIds: string[],
  people: User[],
  judgeDetails: Record<string, { name: string; email: string; phone: string }>,
  showOrganization?: string | null
): ResolvedJudge[] {
  const registryId = resolveConfiguredRegistryId(showOrganization);
  return judgeIds.map(id => {
    const person = people.find(p => p.id === id);
    const details = judgeDetails[id];
    const credential = judgeCredentialForShow(person, showOrganization);
    return {
      id,
      name: person ? `${person.firstName} ${person.lastName}` : details?.name || 'Unknown Judge',
      judgeNumber: credential?.number ?? '',
      ...(registryId && credential ? { organization: credential.organization } : {}),
    };
  });
}

/**
 * Returns true if start date is on or before end date (or either is missing).
 */
export function isValidDateRange(startDate?: string, endDate?: string): boolean {
  if (!startDate || !endDate) return true;
  return !isAfter(new Date(startDate), new Date(endDate));
}

/**
 * True unless the entry window opens after it closes, compared on the days and times as picked
 * (MYK9-2679) in the show's `timezone` when there is one, or either end is missing.
 */
export function isValidEntryDates(
  openDate?: string,
  closeDate?: string,
  openTime?: string,
  closeTime?: string,
  timezone?: string
): boolean {
  const open = entryPick(openDate, openTime, 'open');
  const close = entryPick(closeDate, closeTime, 'close');
  return !open || !close || !entryPicksOutOfOrder(open, close, entryOrderZone(timezone));
}

/**
 * Split all people into "suggested" (has one of the given roles) and "others".
 * Both groups are filtered by searchTerm. Used by OfficialPicker.
 *
 * `excludeIds` removes people who cannot be picked for this official — e.g. the
 * person already selected as the OTHER official (a Chairman and Secretary cannot
 * be the same person). Excluding an id that isn't present is a harmless no-op.
 */
export function groupPeopleForOfficial(
  people: User[],
  suggestedRoles: UserRole[],
  searchTerm: string,
  excludeIds: string[] = []
): { suggested: User[]; others: User[] } {
  const exclude = new Set(excludeIds);
  const sorted = getAllPeopleSorted(people).filter(p => !exclude.has(p.id));
  const filtered = filterPeopleByName(sorted, searchTerm);
  return {
    suggested: filtered.filter(p => p.roles?.some(r => suggestedRoles.includes(r as UserRole))),
    others: filtered.filter(p => !p.roles?.some(r => suggestedRoles.includes(r as UserRole))),
  };
}

/**
 * Split people (minus already-selected) into "qualified" (has judge_qualifications)
 * and "others". Both groups are filtered by searchTerm. Used by JudgesPicker.
 */
export function groupPeopleForJudges(
  people: User[],
  selectedIds: string[],
  searchTerm: string,
  showOrganization?: string | null
): { qualified: User[]; others: User[] } {
  const sorted = getAllPeopleSorted(people);
  const available = sorted.filter(p => !selectedIds.includes(p.id));
  // By name or email, and by the judge number the picker shows beside them (MYK9-3699).
  const byNameOrEmail = new Set(filterPeopleByName(available, searchTerm));
  const filtered = available.filter(p => {
    const number = judgeCredentialForShow(p, showOrganization)?.number;
    return (
      byNameOrEmail.has(p) ||
      judgeMatchesSearch(`${p.firstName} ${p.lastName}`, number ? [number] : [], searchTerm)
    );
  });
  // On a configured registry "qualified" means qualified FOR IT: a judge holding only another
  // registry's credential cannot go on this show's paperwork (MYK9-1580).
  const isQualified = resolveConfiguredRegistryId(showOrganization)
    ? (p: User) => isPersonQualifiedForOrganization(p, showOrganization)
    : (p: User) => (p.judgeInfo?.qualifications?.length ?? 0) > 0;
  return {
    qualified: filtered.filter(isQualified),
    others: filtered.filter(p => !isQualified(p)),
  };
}
