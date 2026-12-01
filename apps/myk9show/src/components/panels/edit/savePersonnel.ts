/**
 * MYK9-2642: writes the Personnel draft at Save Changes, with the same RPCs the controls called
 * when each saved on its own. Order: Chair, Secretary, Steward, then each mailing address (it
 * names the official the pick just made), then the committee. Each part reports on its own field;
 * a part that fails stays in the returned draft so Save can be pressed again.
 */

import { supabase } from '@/services/database/supabaseClient';
import { fetchShowOfficials } from '@/hooks/queries/useShowOfficials';
import { OfficialAlreadyHoldsRoleError } from '@/components/shows/wizard/steps/useCreateOfficialPerson';
import {
  addCommitteeMember,
  clearShowCommittee,
  copyClubCommitteeToShow,
  getCommittee,
  removeCommitteeMember,
  setCommitteeSortOrders,
  SHOW_HAS_OWN_COMMITTEE,
} from '@/services/database/club-memberships/committee';
import { logger } from '@/services/LoggingService';
import { replaceShowOfficial } from './replaceShowOfficial';
import { deviceIsOffline } from './panelSaveErrors';
import {
  addressFieldOf,
  CLUB_MEMBER_PREFIX,
  OFFLINE_SAVE_MESSAGE,
  type AddressRole,
  type CommitteeDraft,
  type PersonnelDraft,
  type PersonnelErrors,
  type PersonnelRole,
} from './personnelDraft';

const ROLE_LABEL: Record<PersonnelRole, string> = {
  chairman: 'Chair',
  secretary: 'Secretary',
  steward: 'Steward',
};

const SCOPE = (showId: string) => ({ kind: 'show', showId }) as const;

export interface SavePersonnelResult {
  /** What still has to be saved: the parts that failed. */
  remaining: PersonnelDraft;
  /** One message per failed field. */
  errors: PersonnelErrors;
  /** True when anything was written, so the officials and premium reads must be refetched. */
  wroteOfficials: boolean;
  wroteCommittee: boolean;
}

function errorMessage(err: unknown): string {
  return err && typeof err === 'object' && 'message' in err
    ? String((err as { message: unknown }).message)
    : String(err);
}

function errorCode(err: unknown): string {
  return err && typeof err === 'object' && 'code' in err
    ? String((err as { code: unknown }).code)
    : '';
}

type PickOutcome = { ok: true } | { ok: false; granted: boolean; message: string };

async function saveOfficialPick(
  showId: string,
  role: PersonnelRole,
  personId: string,
  pickedName: string
): Promise<PickOutcome> {
  const label = ROLE_LABEL[role];
  try {
    if (role === 'steward') {
      // Stewards keep grant-only behavior: a steward row also grants ring access.
      const { error } = await supabase.rpc('grant_show_official', {
        p_person_id: personId,
        p_role_name: role,
        p_show_id: showId,
      });
      if (error) throw error;
      return { ok: true };
    }
    const { stillListed, revokeError } = await replaceShowOfficial({ showId, role, personId });
    if (stillListed.length === 0) return { ok: true };
    const names = stillListed.map(h => `${h.firstName} ${h.lastName}`.trim()).join(', ');
    logger.warn('Failed to revoke previous official', 'officials-editor', { error: revokeError });
    return {
      ok: false,
      granted: true,
      message: `${pickedName} is now ${label}, but ${names} ${stillListed.length === 1 ? 'is' : 'are'} still listed. Try again.`,
    };
  } catch (err) {
    if (err instanceof OfficialAlreadyHoldsRoleError) {
      const other = role === 'chairman' ? 'Secretary' : 'Chair';
      return {
        ok: false,
        granted: false,
        message: `${err.personName} is already the ${other}. Pick a different person for ${label}.`,
      };
    }
    logger.warn('Failed to grant official role', 'officials-editor', { error: errorMessage(err) });
    return {
      ok: false,
      granted: false,
      message: deviceIsOffline()
        ? OFFLINE_SAVE_MESSAGE
        : `${label} was not changed: ${errorMessage(err)}. Try again.`,
    };
  }
}

async function saveMailingAddress(
  showId: string,
  role: AddressRole,
  personId: string,
  address: string
): Promise<string | null> {
  const label = ROLE_LABEL[role];
  try {
    const { error } = await supabase.rpc('set_show_official_mailing_address', {
      p_show_id: showId,
      p_role_name: role,
      p_person_id: personId,
      p_address: address.trim(),
    });
    if (error) throw error;
    return null;
  } catch (err) {
    logger.warn('Failed to save premium mailing address', 'officials-editor', {
      error: errorMessage(err),
    });
    if (deviceIsOffline()) return 'You are offline. Reconnect to save this address.';
    if (errorCode(err) === 'P0002') {
      return 'This official was changed by someone else. Refresh this page to see who it is now.';
    }
    return `Could not save the ${label} mailing address: ${errorMessage(err)}`;
  }
}

/**
 * Brings the show's own committee rows to the draft's list: removes, reorders, then adds.
 * Resumable: `onProgress` gets the draft as it stands after each step that wrote, so a Save that
 * fails midway keeps a draft that a retry can finish without redoing (and so duplicating) it.
 */
async function saveCommittee(
  showId: string,
  draft: CommitteeDraft,
  onProgress: (next: CommitteeDraft) => void
): Promise<void> {
  const scope = SCOPE(showId);
  let rows = await getCommittee(scope);
  if (draft.kind === 'club') {
    if (rows.length > 0) await clearShowCommittee(showId);
    return;
  }

  let members = draft.members;
  if (draft.copiedFromClub) {
    if (rows.length > 0) throw new Error(SHOW_HAS_OWN_COMMITTEE);
    await copyClubCommitteeToShow(showId);
    rows = await getCommittee(scope);
    // The copy keeps the club's order, so the nth placeholder is the nth new row.
    members = members.flatMap(member => {
      if (!member.id.startsWith(CLUB_MEMBER_PREFIX)) return [member];
      const row = rows[Number(member.id.slice(CLUB_MEMBER_PREFIX.length))];
      return row ? [{ ...member, id: row.id }] : [];
    });
    // The copy is written: a retry must not copy again (it would find the rows and refuse).
    onProgress({ kind: 'own', members, copiedFromClub: false });
  }

  const keep = new Set(members.map(member => member.id));
  for (const row of rows) {
    if (!keep.has(row.id)) await removeCommitteeMember(scope, row.id);
  }
  const byId = new Map(rows.map(row => [row.id, row]));
  const moves = members.flatMap((member, position) => {
    const row = byId.get(member.id);
    return row && row.sortOrder !== position ? [{ id: row.id, sortOrder: position }] : [];
  });
  if (moves.length > 0) await setCommitteeSortOrders(scope, moves);

  // addCommitteeMember returns no id, so each add is followed by a read to learn the new row's id.
  // The same person may be on the list twice, so the new row is the one id not seen before.
  const known = new Set(rows.map(row => row.id));
  for (const [position, member] of members.entries()) {
    if (!member.target || byId.has(member.id)) continue;
    await addCommitteeMember(scope, member.target, position);
    const added = (await getCommittee(scope)).find(row => !known.has(row.id));
    if (!added) continue;
    known.add(added.id);
    members = members.map(m => (m === member ? { id: added.id, name: member.name } : m));
    onProgress({ kind: 'own', members, copiedFromClub: false });
  }
}

export async function savePersonnel(
  showId: string,
  draft: PersonnelDraft
): Promise<SavePersonnelResult> {
  const remaining: PersonnelDraft = {
    picks: {},
    addresses: {},
    addressHolders: {},
    committee: null,
  };
  const errors: PersonnelErrors = {};
  let wroteOfficials = false;
  let wroteCommittee = false;

  // The holders the addresses belong to: a pick, else the official the field showed when the
  // address was typed (so the server refuses if someone replaced them since), else whoever the
  // server lists right now.
  const holderOf: Partial<Record<AddressRole, string>> = {};
  const needsHolders = Object.keys(draft.addresses).some(
    role => !draft.picks[role as AddressRole] && !draft.addressHolders[role as AddressRole]
  );
  const current = needsHolders ? await fetchShowOfficials(showId).catch(() => null) : null;
  const chairHolder = current?.chairmen[0]?.personId;
  const secretaryHolder = current?.secretaries[0]?.personId;
  if (chairHolder) holderOf.chairman = chairHolder;
  if (secretaryHolder) holderOf.secretary = secretaryHolder;

  const keepAddress = (role: AddressRole, text: string) => {
    remaining.addresses[role] = text;
    const holder = draft.addressHolders[role];
    if (holder) remaining.addressHolders[role] = holder;
  };

  const failedPicks = new Set<PersonnelRole>();
  for (const role of ['chairman', 'secretary', 'steward'] as const) {
    const pick = draft.picks[role];
    if (!pick) continue;
    const outcome = await saveOfficialPick(showId, role, pick.personId, pick.name);
    wroteOfficials = true;
    if (outcome.ok) continue;
    errors[role] = outcome.message;
    if (!outcome.granted) {
      remaining.picks[role] = pick;
      failedPicks.add(role);
    }
  }

  for (const role of ['chairman', 'secretary'] as const) {
    const text = draft.addresses[role];
    if (text === undefined) continue;
    const field = addressFieldOf(role);
    const pick = draft.picks[role];
    if (pick && failedPicks.has(role)) {
      errors[field] = `Not saved: the ${ROLE_LABEL[role]} change did not save.`;
      keepAddress(role, text);
      continue;
    }
    const personId = pick?.personId ?? draft.addressHolders[role] ?? holderOf[role];
    if (!personId) {
      errors[field] = deviceIsOffline()
        ? 'You are offline. Reconnect to save this address.'
        : `Could not save the ${ROLE_LABEL[role]} mailing address. Refresh this page and try again.`;
      keepAddress(role, text);
      continue;
    }
    const message = await saveMailingAddress(showId, role, personId, text);
    wroteOfficials = true;
    if (message) {
      errors[field] = message;
      keepAddress(role, text);
    }
  }

  if (draft.committee) {
    // What a failed Save keeps: the draft with every step that did write already recorded.
    let progress: CommitteeDraft = draft.committee;
    try {
      await saveCommittee(showId, draft.committee, next => {
        progress = next;
      });
      wroteCommittee = true;
    } catch (err) {
      logger.warn('Failed to save show committee', 'officials-editor', {
        error: errorMessage(err),
      });
      wroteCommittee = true;
      remaining.committee = progress;
      errors.committee = deviceIsOffline()
        ? OFFLINE_SAVE_MESSAGE
        : errorMessage(err) === SHOW_HAS_OWN_COMMITTEE
          ? `${SHOW_HAS_OWN_COMMITTEE} Close this dialog and reopen it to see it.`
          : "We couldn't save the committee. Check it below, then press Save Changes again.";
    }
  }

  return { remaining, errors, wroteOfficials, wroteCommittee };
}
