import {
  matchVenueProfileKey,
  resolveVenueSupplemental,
  venueKey,
  type VenueProfileRow,
} from '../../../../../supabase/functions/_shared/venueProfile.ts';
import type {
  ClubPremiumTemplate,
  ClubVenueProfile,
  PremiumSupplemental,
} from '@/types/premium-types';

/** MYK9-3128: the club venue profile that applies to a show, by the same rule generate-premium uses. */
export function profileForShow(
  profiles: ReadonlyArray<ClubVenueProfile>,
  show: { venueName?: string | null | undefined; location?: string | null | undefined }
): ClubVenueProfile | null {
  const key = matchVenueProfileKey(
    profiles.map(p => venueKey(p.venueName) ?? ''),
    show
  );
  return key ? (profiles.find(p => venueKey(p.venueName) === key) ?? null) : null;
}

function asRow(profile: ClubVenueProfile | null): VenueProfileRow | null {
  return profile
    ? {
        vet_clinic_name: profile.vetClinicName,
        vet_clinic_address: profile.vetClinicAddress,
        vet_clinic_phone: profile.vetClinicPhone,
        accommodations: profile.accommodations,
      }
    : null;
}

/** The vet and hotels the premium prints for this show: the profile's where it has any, else the template's. */
export function resolveShowVenueContacts(
  template: ClubPremiumTemplate | null,
  profile: ClubVenueProfile | null
) {
  return resolveVenueSupplemental(
    template
      ? {
          vet_clinic_name: template.vetClinicName,
          vet_clinic_address: template.vetClinicAddress,
          vet_clinic_phone: template.vetClinicPhone,
          accommodations: template.accommodations,
        }
      : null,
    asRow(profile)
  );
}

/**
 * A republished premium keeps the secretary's saved edits, except what depends on the venue: when the show now
 * resolves to another venue profile than the one the saved premium was built from, the freshly resolved vet and
 * hotels replace the saved ones.
 */
export function reconcileVenueSupplemental(
  saved: PremiumSupplemental,
  fresh: PremiumSupplemental
): PremiumSupplemental {
  if ((saved.venueProfileKey ?? null) === (fresh.venueProfileKey ?? null)) return saved;
  return {
    ...saved,
    vetClinic: fresh.vetClinic,
    accommodations: fresh.accommodations,
    venueProfileKey: fresh.venueProfileKey ?? null,
  };
}
