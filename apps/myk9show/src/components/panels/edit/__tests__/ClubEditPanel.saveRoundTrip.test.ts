/**
 * MYK9-2812 — every field the Edit Club panel saves must come back when the
 * panel reopens.
 *
 * Club Type and Founded were on Basic Info and in the form schema, but the club
 * row has no column for either, so the save dropped them behind a "saved"
 * toast. They were removed. This walks the panel's whole save path for every
 * field in the form schema (form data -> Club -> replica -> Supabase row ->
 * replica -> Club -> form data), so a field added to the panel without a place
 * to store it fails here.
 */

import { describe, it, expect, vi } from 'vitest';
import { clubEditSchema, clubToFormData, formDataToClub } from '../ClubEditPanel/formData';
import type { ClubEditFormData } from '../ClubEditPanel/formData';
import { clubToReplicated, replicatedToClub } from '@/store/clubStore';
import {
  ReplicatedClubsTable,
  rowToClub,
  type ReplicatedClub,
} from '@/services/replication/ReplicatedClubsTable';
import type { Club } from '@/types/club-types';

vi.mock('@myk9/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/core')>()),
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn(), info: vi.fn() },
}));

type ClubRow = Parameters<typeof rowToClub>[0];

const CLUB_ID = 'club-2812';

/** A value for every field the panel's schema holds, none of them a default. */
const EVERY_FIELD: ClubEditFormData = {
  name: 'Heartland Scent Work Club',
  email: 'secretary@heartland.example',
  phone: '555-0142',
  website: 'https://heartland.example',
  description: 'Scent work trials in eastern Kansas.',
  logo: 'https://cdn.example/heartland-logo.png',
  street: '12 Kennel Road',
  city: 'Lawrence',
  state: 'KS',
  zipCode: '66044',
  country: 'CA',
  accentColor: '#336699',
};

const baseClub: Club = {
  id: CLUB_ID,
  name: 'Old name',
  email: '',
  phone: '',
  description: '',
  logo: '',
  coverImage: '',
  accentColor: '',
  address: { street: '', city: '', state: '', zipCode: '', country: 'US' },
  upcomingShows: [],
  pastShows: [],
};

/** The Supabase row the replica queues when the panel saves `club`. */
async function queuedRow(club: Club): Promise<ClubRow> {
  const table = new ReplicatedClubsTable();
  vi.spyOn(table, 'get').mockResolvedValue(clubToReplicated(baseClub));
  const writeAndQueue = vi
    .spyOn(table as unknown as { writeAndQueue: () => Promise<unknown> }, 'writeAndQueue')
    .mockResolvedValue({ mutationId: 'm-1' });

  await table.updateClub(CLUB_ID, clubToReplicated(club));

  const [, , mutation] = writeAndQueue.mock.calls[0] as unknown as [
    string,
    ReplicatedClub,
    { payload: ClubRow },
  ];
  return mutation.payload;
}

describe('Edit Club save round trip (MYK9-2812)', () => {
  it('the fixture covers every field in the panel schema', () => {
    expect(Object.keys(EVERY_FIELD).sort()).toEqual(Object.keys(clubEditSchema.shape).sort());
  });

  it('reads back every field the panel saves', async () => {
    const saved: Club = { ...baseClub, ...formDataToClub(EVERY_FIELD), id: CLUB_ID };

    const row = await queuedRow(saved);
    const reopened = clubToFormData(replicatedToClub(rowToClub(row)));

    for (const field of Object.keys(clubEditSchema.shape)) {
      expect({ field, value: reopened[field] }).toEqual({ field, value: EVERY_FIELD[field] });
    }
  });

  it('offers no Club Type or Founded field', () => {
    expect(clubEditSchema.shape).not.toHaveProperty('clubType');
    expect(clubEditSchema.shape).not.toHaveProperty('founded');
  });
});
