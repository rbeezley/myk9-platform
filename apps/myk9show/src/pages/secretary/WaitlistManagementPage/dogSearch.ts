import type { WaitlistEntry, WaitlistOffer } from './types';

/**
 * The one dog search of the Waitlist tab, for the waiting queues and the Offered group alike:
 * part of the call name or of a registered name (MYK9-3525).
 */
export function matchesDogSearch(
  { dog }: WaitlistEntry | WaitlistOffer,
  searchTerm: string
): boolean {
  const search = searchTerm.toLowerCase();
  const names = [dog?.call_name, dog?.name, ...(dog?.registered_names ?? [])];
  return !search || names.some(name => name?.toLowerCase().includes(search));
}
