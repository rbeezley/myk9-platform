import type { VenueContact } from '@/types/premium-types';

/** The list as saved: fields trimmed and rows left entirely blank dropped. */
export function cleanContacts(items: VenueContact[]): VenueContact[] {
  return items
    .map(i => ({ name: i.name.trim(), address: i.address.trim(), phone: i.phone.trim() }))
    .filter(i => i.name || i.address || i.phone);
}
