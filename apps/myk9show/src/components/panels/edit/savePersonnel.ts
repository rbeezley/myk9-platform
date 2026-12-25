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
  COMMITTEE_CHANGED,
  replaceShowCommittee,
  SHOW_HAS_OWN_COMMITTEE,
  type ShowCommitteeEntry,
} from '@/services/database/club-memberships/committee';
import { logger } from '@/services/LoggingService';
import { replaceShowOfficial } from './replaceShowOfficial';
import { deviceIsOffline } from './panelSaveErrors';
import {
  addressFieldOf,
  CLUB_MEMBER_PREFIX,
  NEW_MEMBER_PREFIX,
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

export interface SavePersonnelResult {
  /** What still has to be saved: the parts that failed. */
  remaining: PersonnelDraft;
  /** One message per failed field. */
  errors: PersonnelErrors;
  /** True when anything was written, so the officials and premium reads must be refetched. */
  wroteOfficials: boolean;
  /** True only when a write reached the server, so what was read before is now out of date. */
  changedOfficials: boolean;
  wroteCommittee: boolean;
  /**
   * The committee save was refused because the server's list changed after the editor loaded
   * (P0001/P0002). Nothing was written, but the committee reads must be refetched so the
   * reopened dialog shows that list.
   */
  committeeStale: boolean;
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

/** The draft's list as replace_show_committee takes it: one entry per member, in order. */
function committeeEntries(draft: Extract<CommitteeDraft, { kind: 'own' }>): ShowCommitteeEntry[] {
  return draft.members.map(member => {
    if (member.id.startsWith(CLUB_MEMBER_PREFIX)) {
      return {
        club_position: Number(member.id.slice(CLUB_MEMBER_PREFIX.length)),
        name: member.name,
      };
    }
    if (member.id.startsWith(NEW_MEMBER_PREFIX)) {
      if (!member.target) throw new Error(`Committee member ${member.name} has nothing to save.`);
      return 'personId' in member.target
        ? { person_id: member.target.personId }
        : { display_name: member.target.displayName.trim() };
    }
    return { id: member.id };
  });
}

/** MYK9-2650: the whole committee draft in one server call, so a failure writes nothing. */
async function saveCommittee(showId: string, draft: CommitteeDraft): Promise<void> {
  if (draft.kind === 'club') return replaceShowCommittee(showId, null);
  return replaceShowCommittee(showId, committeeEntries(draft), draft.copiedFromClub);
}

function committeeErrorMessage(err: unknown): string {
  if (deviceIsOffline()) return OFFLINE_SAVE_MESSAGE;
  const message = errorMessage(err);
  if (message === SHOW_HAS_OWN_COMMITTEE || message === COMMITTEE_CHANGED) {
    return `${message} Close this dialog and reopen it to see it.`;
  }
  return "We couldn't save the committee. Check it below, then press Save Changes again.";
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
  let changedOfficials = false;
  let wroteCommittee = false;
  let committeeStale = false;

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
    changedOfficials ||= outcome.ok || Boolean(outcome.granted);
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
    changedOfficials ||= !message;
    if (message) {
      errors[field] = message;
      keepAddress(role, text);
    }
  }

  if (draft.committee) {
    try {
      await saveCommittee(showId, draft.committee);
      wroteCommittee = true;
    } catch (err) {
      logger.warn('Failed to save show committee', 'officials-editor', {
        error: errorMessage(err),
      });
      // One transaction: nothing was written, so the whole draft stays for the next Save.
      remaining.committee = draft.committee;
      errors.committee = committeeErrorMessage(err);
      const message = errorMessage(err);
      committeeStale = message === SHOW_HAS_OWN_COMMITTEE || message === COMMITTEE_CHANGED;
    }
  }

  return {
    remaining,
    errors,
    wroteOfficials,
    changedOfficials,
    wroteCommittee,
    committeeStale,
  };
}
