// Parse the stripe-connect-bank request body (MYK9-1984). Deno-free so it runs under vitest.
//
// `details` reads the club's payout bank (name and last four) from Stripe; `change` asks
// Stripe for a one-time link into the club's Express dashboard, where the bank is changed.

export type BankAction = 'details' | 'change';

export interface BankRequest {
  club_id: string;
  action: BankAction;
}

export type ParsedBankRequest =
  | { ok: true; value: BankRequest }
  | { ok: false; error: 'Invalid JSON body' | 'Missing required parameters: club_id, action' };

export function parseBankRequest(rawBody: string): ParsedBankRequest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, error: 'Invalid JSON body' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid JSON body' };
  }
  const { club_id, action } = parsed as Record<string, unknown>;
  if (typeof club_id !== 'string' || !club_id || (action !== 'details' && action !== 'change')) {
    return { ok: false, error: 'Missing required parameters: club_id, action' };
  }
  return { ok: true, value: { club_id, action } };
}
