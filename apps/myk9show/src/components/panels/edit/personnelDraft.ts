/**
 * MYK9-2642: the Edit Show Personnel tab holds drafts like every other tab. Nothing here is
 * written until Save Changes; Cancel drops it. The draft names only what differs from the server,
 * so an untouched control writes nothing.
 */

import type { CommitteeTarget } from '@/types/committee-types';

export type PersonnelRole = 'chairman' | 'secretary' | 'steward';
export type AddressRole = 'chairman' | 'secretary';
/** Where a failure is shown: the control that failed. */
export type PersonnelField = PersonnelRole | 'chairmanAddress' | 'secretaryAddress' | 'committee';

export interface PersonnelPick {
  personId: string;
  /** For the saved line and the picker's name; the people list may not have a new person yet. */
  name: string;
}

export interface CommitteeDraftMember {
  /** A row id for a member the server holds; `new:` or `club:` ids are not rows yet. */
  id: string;
  name: string;
  /** Set only on a member added in this draft. */
  target?: CommitteeTarget;
}

export type CommitteeDraft =
  /** "Use the club's committee": the show's own rows go at Save. */
  | { kind: 'club' }
  /** The show's own list as it will be after Save. */
  | { kind: 'own'; members: CommitteeDraftMember[]; copiedFromClub: boolean };

export interface PersonnelDraft {
  picks: Partial<Record<PersonnelRole, PersonnelPick>>;
  /** Address text for the official the field shows (the pick, else the saved holder). */
  addresses: Partial<Record<AddressRole, string>>;
  /**
   * The person the field showed when its address was typed. Save names this person, so the
   * server refuses (P0002) when someone else replaced the official in the meantime.
   */
  addressHolders: Partial<Record<AddressRole, string>>;
  /** null: the committee is as the server has it. */
  committee: CommitteeDraft | null;
}

export type PersonnelErrors = Partial<Record<PersonnelField, string>>;

export const EMPTY_PERSONNEL_DRAFT: PersonnelDraft = {
  picks: {},
  addresses: {},
  addressHolders: {},
  committee: null,
};

export const NEW_MEMBER_PREFIX = 'new:';
export const CLUB_MEMBER_PREFIX = 'club:';

export const addressFieldOf = (role: AddressRole): PersonnelField =>
  role === 'chairman' ? 'chairmanAddress' : 'secretaryAddress';

export function isPersonnelDirty(draft: PersonnelDraft): boolean {
  return (
    Object.keys(draft.picks).length > 0 ||
    Object.keys(draft.addresses).length > 0 ||
    draft.committee !== null
  );
}

/**
 * The committee draft to keep, or null when it matches the server's own rows. Run on every
 * committee edit, so undoing a change leaves Save disabled again.
 */
export function normalizeCommitteeDraft(
  draft: CommitteeDraft | null,
  serverIds: readonly string[]
): CommitteeDraft | null {
  if (!draft) return null;
  if (draft.kind === 'club') return serverIds.length > 0 ? draft : null;
  if (draft.copiedFromClub) return draft;
  const same =
    draft.members.length === serverIds.length &&
    draft.members.every((member, index) => member.id === serverIds[index]);
  return same ? null : draft;
}

/** The text under a failed field when the device has no network. */
export const OFFLINE_SAVE_MESSAGE = 'You are offline. Reconnect, then press Save Changes again.';
