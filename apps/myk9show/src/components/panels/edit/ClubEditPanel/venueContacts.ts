import type { VenueContact } from '@/types/premium-types';

/** The list as saved: fields trimmed and rows left entirely blank dropped. */
export function cleanContacts(items: VenueContact[]): VenueContact[] {
  return items
    .map(i => ({ name: i.name.trim(), address: i.address.trim(), phone: i.phone.trim() }))
    .filter(i => i.name || i.address || i.phone);
}

/** The database's limits on one venue (club_venue_profiles checks), so the editor can say which field is too long. */
const TEXT_LIMITS: Array<[keyof VenueDraftText, number, string]> = [
  ['venueName', 200, 'Venue name'],
  ['vetClinicName', 200, 'Vet clinic name'],
  ['vetClinicAddress', 400, 'Vet clinic address'],
  ['vetClinicPhone', 60, 'Vet clinic phone'],
  ['emergencyLine', 200, 'Emergency line'],
  ['directions', 4000, 'Directions'],
];
const MAX_CONTACTS = 20;

interface VenueDraftText {
  venueName: string;
  vetClinicName: string | null;
  vetClinicAddress: string | null;
  vetClinicPhone: string | null;
  emergencyLine: string | null;
  directions: string | null;
}

/** The first thing wrong with a venue about to be saved, in plain words, or null when it is within the limits. */
export function venueDraftProblem(
  draft: VenueDraftText & {
    hospitals: VenueContact[];
    accommodations: VenueContact[];
    campgrounds: VenueContact[];
    restaurants: VenueContact[];
  }
): string | null {
  for (const [key, max, label] of TEXT_LIMITS) {
    const length = (draft[key] ?? '').length;
    if (length > max)
      return `${label} is ${length - max} characters too long (the limit is ${max}).`;
  }
  const lists: Array<[VenueContact[], string]> = [
    [draft.hospitals, 'hospitals'],
    [draft.accommodations, 'hotels'],
    [draft.campgrounds, 'campgrounds'],
    [draft.restaurants, 'places to eat'],
  ];
  for (const [list, label] of lists) {
    if (list.length > MAX_CONTACTS) return `Keep ${label} to ${MAX_CONTACTS} or fewer.`;
  }
  return null;
}
