import { getPaperScoringClassHref } from '@/pages/scoring/scoringRoutes';

export interface EntryManagementHrefInput {
  showId: string;
  trialId?: string | null;
  classId?: string | null;
  attention?: 'all' | 'pending' | 'missing_information' | 'accepted' | 'waitlist' | 'issues';
  payment?:
    'all' | 'pending' | 'paid_online' | 'paid_by_check' | 'paid_by_cash' | 'waived' | 'refunded';
  mode?: 'review' | 'day-of';
  tab?: 'entries' | 'move-ups' | 'pulls' | 'waitlist';
  /** Open this entry's own form (Entry Forms resolves the entry to its registration). */
  entryId?: string;
  /** Open this entry form by its id (MYK9-2480: a saved desk payment names only its form). */
  registrationId?: string;
}

export function getEntryManagementHref(input: EntryManagementHrefInput): string {
  const params = new URLSearchParams();
  if (input.tab && input.tab !== 'entries') params.set('tab', input.tab);
  if (input.mode) params.set('mode', input.mode);
  if (input.attention && input.attention !== 'all') params.set('attention', input.attention);
  if (input.payment && input.payment !== 'all') params.set('payment', input.payment);
  if (input.trialId) params.set('trial', input.trialId);
  if (input.classId) params.set('class', input.classId);
  if (input.entryId) params.set('entry', input.entryId);
  if (input.registrationId) params.set('registration', input.registrationId);
  // A bare trial/class link means "this scope's forms", so name the queue that shows them all.
  // The cockpit opens on every form when no queue is named (MYK9-1594), so this is explicit
  // rather than required; show-wide links stay bare.
  const scoped = Boolean(input.trialId || input.classId);
  const narrowed =
    (input.attention && input.attention !== 'all') ||
    (input.payment && input.payment !== 'all') ||
    (input.tab && input.tab !== 'entries');
  if (scoped && !narrowed) params.set('queue', 'all');
  const query = params.toString();
  return `/shows/${encodeURIComponent(input.showId)}/entries${query ? `?${query}` : ''}`;
}

export function getClassReviewHref(input: {
  showId: string;
  trialId?: string | null;
  classId: string;
}): string {
  return getEntryManagementHref({ ...input, attention: 'pending', mode: 'review' });
}

export function getClassMissingInformationHref(input: {
  showId: string;
  trialId?: string | null;
  classId: string;
}): string {
  return getEntryManagementHref({ ...input, attention: 'missing_information', mode: 'review' });
}

export function getClassPaymentDueHref(input: {
  showId: string;
  trialId?: string | null;
  classId: string;
}): string {
  return getEntryManagementHref({
    ...input,
    attention: 'accepted',
    payment: 'pending',
    mode: 'review',
  });
}

/** The whole show's entry forms with payment due: the class link's filter, with no class. */
export function getShowPaymentDueHref(showId: string): string {
  return getEntryManagementHref({
    showId,
    attention: 'accepted',
    payment: 'pending',
    mode: 'review',
  });
}

export function getClassDayOfHref(input: {
  showId: string;
  trialId?: string | null;
  classId: string;
}): string {
  return getEntryManagementHref({ ...input, attention: 'accepted', mode: 'day-of' });
}

export function getClassScoringHref(classId: string): string {
  return getPaperScoringClassHref(classId);
}
