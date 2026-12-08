/**
 * Plain sentences for the merge preview (plan: "What the admin sees", step 3), e.g.
 * "2 dogs, 3 entries and 1 club membership move to Kim Kept." Pure, so the wording is tested
 * without the sheet.
 */
import type { MergePreview, MergePreviewMove, MergePreviewRole } from './personMergePreview';

/** Singular and plural for the columns an admin will recognise; the rest fall back to the table. */
const LABELS: Record<string, [string, string]> = {
  'dogs.owner_id': ['dog', 'dogs'],
  'dogs.co_owner_id': ['co-owned dog', 'co-owned dogs'],
  'dogs.breeder_id': ['dog they bred', 'dogs they bred'],
  'entries.handler_id': ['entry', 'entries'],
  'enrollments.handler_id': ['show enrollment', 'show enrollments'],
  'waitlist_entries.handler_id': ['waitlist entry', 'waitlist entries'],
  'entry_cart_items.handler_id': ['cart line', 'cart lines'],
  'entry_carts.exhibitor_id': ['past cart', 'past carts'],
  'club_members.person_id': ['club membership', 'club memberships'],
  'club_officers.person_id': ['club office', 'club offices'],
  'judge_qualifications.person_id': ['judge qualification', 'judge qualifications'],
  'judge_certifications.person_id': ['judge certification', 'judge certifications'],
  'judge_assignments.person_id': ['judging assignment', 'judging assignments'],
  'support_tickets.owner_id': ['support ticket', 'support tickets'],
  'training_journal_entries.owner_id': ['training journal entry', 'training journal entries'],
  'manual_results.owner_id': ['result they recorded', 'results they recorded'],
};

/** user_roles is described role by role, so it is left out of the counts. */
const DESCRIBED_ELSEWHERE = new Set(['user_roles.user_id', 'user_roles.auth_user_id']);

function label(move: MergePreviewMove): [string, string] {
  const known = LABELS[`${move.table}.${move.column}`];
  if (known) return known;
  const words = move.table.replace(/_/g, ' ');
  return [`${words} record`, `${words} records`];
}

export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function count(n: number, [one, many]: [string, string]): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function roleSentence(role: MergePreviewRole, keptName: string): string {
  const name = role.role.charAt(0).toUpperCase() + role.role.slice(1).replace(/_/g, ' ');
  const scope = role.show ? ` for ${role.show}` : role.club ? ` for ${role.club}` : '';
  if (role.turnsOn)
    return `${keptName}'s ${name} role${scope} is not active now and turns back on.`;
  if (role.keptAlreadyHas) return `${keptName} already has the ${name} role${scope}.`;
  const inactive = role.active ? '' : ' (not active)';
  return `The ${name} role${scope}${inactive} moves to ${keptName}.`;
}

export interface MergeSentences {
  moves: string;
  dedupes: string[];
  signIn: string | null;
  roles: string[];
  fills: string[];
}

export function mergePreviewSentences(preview: MergePreview): MergeSentences {
  const keptName = preview.kept?.name || 'the kept record';
  const counted = preview.moves.filter(m => !DESCRIBED_ELSEWHERE.has(`${m.table}.${m.column}`));
  const parts = counted.map(m => count(m.rows, label(m)));
  const moves = parts.length
    ? `${joinList(parts)} ${parts.length === 1 && counted[0].rows === 1 ? 'moves' : 'move'} to ${keptName}.`
    : `Nothing else is attached to the other record, so nothing moves to ${keptName}.`;

  const dedupes = counted
    .filter(m => m.collisions > 0)
    .map(
      m =>
        `Up to ${count(m.collisions, label(m))} ${m.collisions === 1 ? 'is' : 'are'} already on ${keptName}'s record. The duplicate is set aside, and undo brings it back.`
    );

  let signIn: string | null = null;
  if (preview.keptSignInEmail && preview.otherSignInEmail) {
    signIn = `${keptName} signs in with ${preview.keptSignInEmail}. The sign-in ${preview.otherSignInEmail} is turned off, not deleted.`;
  } else if (preview.keptSignInEmail) {
    signIn = preview.kept?.hasSignIn
      ? `${keptName} keeps the sign-in ${preview.keptSignInEmail}.`
      : `The sign-in ${preview.keptSignInEmail} moves to ${keptName}.`;
  }

  const fills = preview.fills.map(
    f => `${keptName}'s blank ${f.field.replace(/_/g, ' ')} is filled in: ${f.value}.`
  );

  return {
    moves,
    dedupes,
    signIn,
    // Two rows for one role read as one sentence.
    roles: [...new Set(preview.roles.map(r => roleSentence(r, keptName)))],
    fills,
  };
}
