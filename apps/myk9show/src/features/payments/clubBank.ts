// The club's payout bank after set-up (MYK9-1984): read its name and last four digits from
// Stripe, or open the club's Stripe Express dashboard to change it. Both go through the
// stripe-connect-bank edge function; the app never holds bank numbers. Online-only by design:
// the answer lives at Stripe, and nothing here is needed at ringside.
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { isEdgeStepUpRefusal, stepUpRefusalError } from '@/features/step-up/edgeStepUpRefusal';

export interface ClubPayoutDestination {
  kind: 'bank' | 'card';
  /** The bank's name, or the card brand; null when Stripe does not say. */
  name: string | null;
  last4: string;
}

export interface ClubBankDetails {
  destination: ClubPayoutDestination | null;
  /** The email on the club's Stripe account, where Stripe can send a sign-in code. */
  sign_in_email: string | null;
}

export const CLUB_BANK_FALLBACK_ERROR =
  "We couldn't reach Stripe just now. Please try again in a moment.";

/** Plain words for each code stripe-connect-bank returns; never raw Stripe text. */
const BANK_ERROR_MESSAGES: Record<string, string> = {
  not_connected: 'Your club’s bank set-up isn’t finished yet, so there is nothing to change.',
  stripe_account_unavailable:
    'Stripe won’t open your club’s account right now. Email support@myk9show.com and we’ll sort it out with Stripe.',
  stripe_unavailable: CLUB_BANK_FALLBACK_ERROR,
  'Only this club’s admins can see or change its bank account.':
    'Only this club’s admins can see or change its bank account.',
  'Authentication failed':
    'Your sign-in session has expired. Please sign in again, then try once more.',
};

export function mapClubBankError(raw: string | undefined | null): string {
  return (raw && BANK_ERROR_MESSAGES[raw]) || CLUB_BANK_FALLBACK_ERROR;
}

async function invokeClubBank<T>(body: { club_id: string; action: 'details' | 'change' }) {
  const { data, error } = await supabase.functions.invoke('stripe-connect-bank', { body });
  if (error) {
    if (await isEdgeStepUpRefusal(error)) throw stepUpRefusalError();
    let raw: string | undefined;
    const context = (error as { context?: Response }).context;
    if (context && typeof context.clone === 'function') {
      try {
        raw = (await context.clone().json())?.error;
      } catch {
        // keep the fallback copy
      }
    }
    throw new Error(mapClubBankError(raw));
  }
  return data as T;
}

export async function fetchClubBankDetails(clubId: string): Promise<ClubBankDetails> {
  const data = await invokeClubBank<Partial<ClubBankDetails>>({
    club_id: clubId,
    action: 'details',
  });
  return { destination: data?.destination ?? null, sign_in_email: data?.sign_in_email ?? null };
}

/** A one-time link into the club's Stripe dashboard. Asks for the password first. */
export async function startChangeClubBank(clubId: string): Promise<string> {
  const data = await invokeClubBank<{ url?: string }>({ club_id: clubId, action: 'change' });
  if (!data?.url) throw new Error(CLUB_BANK_FALLBACK_ERROR);
  return data.url;
}

export function clubBankDetailsQueryKey(clubId: string) {
  return ['club-bank-details', clubId] as const;
}

/** Read only while `enabled` (this club's admin, payouts on); one retry, then say so. */
export function useClubBankDetails(clubId: string, enabled: boolean) {
  return useQuery({
    queryKey: clubBankDetailsQueryKey(clubId),
    queryFn: () => fetchClubBankDetails(clubId),
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
}
