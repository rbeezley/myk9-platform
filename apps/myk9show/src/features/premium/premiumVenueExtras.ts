import type { PremiumSupplemental, VenueContact } from '@/types/premium-types';

/**
 * MYK9-3128: what a club knows about the venue beyond the vet and hotels (animal hospitals, campgrounds, places
 * to eat, an emergency number, directions), turned into printable blocks that every premium style renders the same way.
 * No block is returned for an empty list, so no style prints a heading with nothing under it.
 */
export interface VenueExtraBlock {
  title: string;
  entries: Array<{ name: string; detail: string }>;
}

function contactEntries(
  contacts: readonly VenueContact[] | undefined,
  formatPhone: (raw: string) => string
): VenueExtraBlock['entries'] {
  return (contacts ?? [])
    .map(c => ({
      name: c.name?.trim() ?? '',
      detail: [c.address?.trim(), formatPhone(c.phone ?? '').trim()].filter(Boolean).join(' · '),
    }))
    .filter(e => e.name !== '' || e.detail !== '');
}

export function buildVenueExtraBlocks(
  info: PremiumSupplemental['venueInfo'],
  formatPhone: (raw: string) => string
): VenueExtraBlock[] {
  if (!info) return [];
  const blocks: VenueExtraBlock[] = [];
  const emergency = info.emergencyLine?.trim();
  if (emergency)
    blocks.push({ title: 'Emergency Line', entries: [{ name: emergency, detail: '' }] });
  const hospitals = contactEntries(info.hospitals, formatPhone);
  if (hospitals.length > 0) blocks.push({ title: 'Animal Hospitals', entries: hospitals });
  const camps = contactEntries(info.campgrounds, formatPhone);
  if (camps.length > 0) blocks.push({ title: 'Camping', entries: camps });
  const eateries = contactEntries(info.restaurants, formatPhone);
  if (eateries.length > 0) blocks.push({ title: 'Places to Eat', entries: eateries });
  const directions = info.directions?.trim();
  if (directions) blocks.push({ title: 'Directions', entries: [{ name: '', detail: directions }] });
  return blocks;
}
