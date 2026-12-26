// CRUD for club_venue_profiles (MYK9-3128): what a club knows about each venue it holds trials at.

import type { ClubVenueProfile, VenueContact } from '../../../types/premium-types';
import { untypedFrom } from '../_shared/untyped-from';

const profilesTable = () => untypedFrom('club_venue_profiles');

function contacts(value: unknown): VenueContact[] {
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

function rowToProfile(row: Record<string, unknown>): ClubVenueProfile {
  return {
    id: row.id as string,
    clubId: row.club_id as string,
    venueName: row.venue_name as string,
    vetClinicName: (row.vet_clinic_name as string | null) ?? null,
    vetClinicAddress: (row.vet_clinic_address as string | null) ?? null,
    vetClinicPhone: (row.vet_clinic_phone as string | null) ?? null,
    emergencyLine: (row.emergency_line as string | null) ?? null,
    hospitals: contacts(row.hospitals),
    accommodations: contacts(row.accommodations),
    campgrounds: contacts(row.campgrounds),
    restaurants: contacts(row.restaurants),
    directions: (row.directions as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function profileToRow(p: Partial<ClubVenueProfile>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (p.clubId !== undefined) row.club_id = p.clubId;
  if (p.venueName !== undefined) row.venue_name = p.venueName;
  if (p.vetClinicName !== undefined) row.vet_clinic_name = p.vetClinicName;
  if (p.vetClinicAddress !== undefined) row.vet_clinic_address = p.vetClinicAddress;
  if (p.vetClinicPhone !== undefined) row.vet_clinic_phone = p.vetClinicPhone;
  if (p.emergencyLine !== undefined) row.emergency_line = p.emergencyLine;
  if (p.hospitals !== undefined) row.hospitals = p.hospitals;
  if (p.accommodations !== undefined) row.accommodations = p.accommodations;
  if (p.campgrounds !== undefined) row.campgrounds = p.campgrounds;
  if (p.restaurants !== undefined) row.restaurants = p.restaurants;
  if (p.directions !== undefined) row.directions = p.directions;
  return row;
}

export async function getClubVenueProfiles(clubId: string): Promise<ClubVenueProfile[]> {
  const { data, error } = await profilesTable()
    .select('*')
    .eq('club_id', clubId)
    .order('venue_name')
    .order('id');
  if (error) throw error;
  return (data as Record<string, unknown>[]).map(rowToProfile);
}

export async function createClubVenueProfile(
  input: Omit<ClubVenueProfile, 'id' | 'createdAt' | 'updatedAt'>
): Promise<ClubVenueProfile> {
  const { data, error } = await profilesTable().insert(profileToRow(input)).select().single();
  if (error) throw error;
  return rowToProfile(data as Record<string, unknown>);
}

export async function updateClubVenueProfile(
  id: string,
  updates: Partial<Omit<ClubVenueProfile, 'id' | 'clubId' | 'createdAt' | 'updatedAt'>>
): Promise<ClubVenueProfile> {
  const { data, error } = await profilesTable()
    .update(profileToRow(updates))
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return rowToProfile(data as Record<string, unknown>);
}

export async function deleteClubVenueProfile(id: string): Promise<void> {
  const { error } = await profilesTable().delete().eq('id', id);
  if (error) throw error;
}
