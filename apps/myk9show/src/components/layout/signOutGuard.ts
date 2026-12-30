/**
 * Sign-out guard decision (MYK9-202).
 *
 * Signing out destroys the two things a venue with no internet cannot give
 * back: the Supabase session and the persisted RBAC cache (cleared on
 * sign-out by design for shared devices). Sign-in requires the auth server,
 * so a signed-out device at an offline show site is locked out of a show
 * that is fully replicated on its own disk. The guard puts that consequence
 * at the click instead of in documentation.
 */
import { UserRole } from '@/types/auth-types';

export type SignOutGuardMode = 'none' | 'staff-online' | 'offline' | 'unsent';

/**
 * What this device has not sent, from the one unsent-work source (MYK9-2011):
 * scores waiting or refused, and every other change. Null means the device
 * could not be read, which is never "nothing unsent".
 */
export interface SignOutUnsent {
  scores: number;
  otherChanges: number;
  /** MYK9-2479: cash or check payments saved at the desk and not confirmed. */
  payments?: number;
}

/** What the hosted warning dialog needs to render the right consequences. */
export interface SignOutWarningContext {
  mode: Exclude<SignOutGuardMode, 'none'>;
  unsent: SignOutUnsent | null;
  /** MYK9-3817: ring alerts are on for this device, so signing out stops them. */
  alertsOn?: boolean;
}

/** Roles whose holders plausibly run a device at a connectivity-poor venue. */
export const STAFF_SIGN_OUT_ROLES: readonly string[] = [
  UserRole.SITE_ADMIN,
  UserRole.SECRETARY,
  UserRole.JUDGE,
  UserRole.STEWARD,
  UserRole.CLUB_ADMIN,
  UserRole.CHAIRMAN,
];

export function getSignOutGuardMode({
  isOffline,
  roles,
  unsent,
}: {
  isOffline: boolean;
  roles: readonly string[];
  unsent: SignOutUnsent | null;
}): SignOutGuardMode {
  // Offline sign-out is immediately irreversible for everyone — signing back
  // in is impossible until connectivity returns.
  if (isOffline) return 'offline';
  if (roles.some(role => STAFF_SIGN_OUT_ROLES.includes(role))) return 'staff-online';
  // MYK9-2013: a passcode session has no staff role (its roles are [] or the
  // default exhibitor), so unsent work warns on its own, whoever is signed in.
  if (unsent === null || unsentTotal(unsent) > 0) return 'unsent';
  return 'none';
}

export function unsentTotal(unsent: SignOutUnsent): number {
  return unsent.scores + unsent.otherChanges + (unsent.payments ?? 0);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "2 scores not sent", "1 change not sent", "2 scores and 1 other change not sent". */
export function unsentPhrase(unsent: SignOutUnsent): string {
  const payments = unsent.payments ?? 0;
  if (payments > 0) {
    const rest = unsentTotal({ ...unsent, payments: 0 });
    const paymentPart = `${plural(payments, 'payment', 'payments')} not confirmed`;
    return rest > 0
      ? `${paymentPart}, and ${unsentPhrase({ ...unsent, payments: 0 })}`
      : paymentPart;
  }
  const { scores, otherChanges } = unsent;
  if (scores > 0 && otherChanges > 0) {
    return `${plural(scores, 'score', 'scores')} and ${plural(otherChanges, 'other change', 'other changes')} not sent`;
  }
  if (scores > 0) return `${plural(scores, 'score', 'scores')} not sent`;
  return `${plural(otherChanges, 'change', 'changes')} not sent`;
}
