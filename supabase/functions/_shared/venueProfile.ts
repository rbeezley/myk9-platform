/**
 * MYK9-3128: the club's saved profile for the venue a show is held at. generate-premium reads it so that
 * moving a show to another venue changes the printed vet and hotels. A profile is found by its venue key, the
 * same rule the database stores in club_venue_profiles.venue_key: trimmed, runs of whitespace collapsed to one
 * space, lower-cased. Pure (no Deno or database imports) so a unit test can run it.
 */

export interface VenueContact {
  name: string;
  address: string;
  phone: string;
}

/** The columns of club_venue_profiles this module reads. */
export interface VenueProfileRow {
  vet_clinic_name?: string | null;
  vet_clinic_address?: string | null;
  vet_clinic_phone?: string | null;
  accommodations?: unknown;
  emergency_line?: string | null;
  hospitals?: unknown;
  campgrounds?: unknown;
  restaurants?: unknown;
  directions?: string | null;
}

/**
 * The key of the profile that applies to a show. The show editor saves the venue as the show's Location (the
 * saved venue name is read-only there), so a profile is matched on the Location, or on the saved venue name when the Location is blank.
 * Null when no profile has either name.
 */
/** The show wizard accepts a venue name followed by its address on later lines; the name is the first line. */
function firstLine(text: string | null | undefined): string {
  return (text ?? '').trim().split(/\r?\n/)[0] ?? '';
}

export function matchVenueProfileKey(
  profileKeys: ReadonlyArray<string>,
  show: { venueName?: string | null | undefined; location?: string | null | undefined }
): string | null {
  // The Location is what the show editor changes, so when it is filled in it alone decides: a show moved to a
  // venue with no profile falls back to the template, never to the old saved venue name.
  const candidate = venueKey(firstLine(show.location)) ?? venueKey(show.venueName);
  return candidate && profileKeys.includes(candidate) ? candidate : null;
}

export function venueKey(venueName: string | null | undefined): string | null {
  const key = (venueName ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return key === '' ? null : key;
}

function contactList(value: unknown): VenueContact[] {
  if (!Array.isArray(value)) return [];
  return value.map(item => {
    const row = (item ?? {}) as Record<string, unknown>;
    return {
      name: typeof row.name === 'string' ? row.name : '',
      address: typeof row.address === 'string' ? row.address : '',
      phone: typeof row.phone === 'string' ? row.phone : '',
    };
  });
}

/**
 * The vet and hotels to print: the venue profile's where it has any, else the club template's. A profile with a
 * vet but no hotels still takes the template's hotels, so a club can move to a venue it has only partly filled in.
 */
export function resolveVenueSupplemental(
  template: {
    vet_clinic_name?: unknown;
    vet_clinic_address?: unknown;
    vet_clinic_phone?: unknown;
    accommodations?: unknown;
  } | null,
  profile: VenueProfileRow | null
): { vetClinic: VenueContact | null; accommodations: unknown } {
  const text = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() !== '' ? value : null;

  const profileVet = [
    profile?.vet_clinic_name,
    profile?.vet_clinic_address,
    profile?.vet_clinic_phone,
  ];
  const useProfileVet = profileVet.some(v => text(v) !== null);
  const vet = useProfileVet
    ? profileVet
    : [template?.vet_clinic_name, template?.vet_clinic_address, template?.vet_clinic_phone];
  const [name, address, phone] = vet.map(text);
  const vetClinic =
    name || address || phone
      ? { name: name ?? '', address: address ?? '', phone: phone ?? '' }
      : null;

  const profileHotels = contactList(profile?.accommodations);
  const accommodations =
    profileHotels.length > 0 ? profileHotels : (template?.accommodations ?? []);
  return { vetClinic, accommodations };
}

/**
 * The venue profile's extra printed facts: hospitals, campgrounds, places to eat, emergency line, directions. They exist only on the
 * profile (the club template has none), so a show with no matching profile prints nothing for them (null).
 */
export function resolveVenueInfo(profile: VenueProfileRow | null): {
  emergencyLine: string | null;
  hospitals: VenueContact[];
  campgrounds: VenueContact[];
  restaurants: VenueContact[];
  directions: string | null;
} | null {
  if (!profile) return null;
  const text = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  const info = {
    emergencyLine: text(profile.emergency_line),
    hospitals: contactList(profile.hospitals),
    campgrounds: contactList(profile.campgrounds),
    restaurants: contactList(profile.restaurants),
    directions: text(profile.directions),
  };
  const empty =
    !info.emergencyLine &&
    !info.directions &&
    info.hospitals.length === 0 &&
    info.campgrounds.length === 0 &&
    info.restaurants.length === 0;
  return empty ? null : info;
}
