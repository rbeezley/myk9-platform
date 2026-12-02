/**
 * MYK9-2686: the entry window's clock times are read from the shows row into the replicated
 * show and on to the DB-shaped row the Edit show form and the show reads go through. READ side
 * only: no write path carries them yet.
 */
import { describe, expect, it, vi } from 'vitest';
import { rowToShow } from '../ReplicatedShowsTable';
import { mapReplicatedShowToDbRow } from '@/services/mappers/showMappers';
import type { Database } from '@/types/supabase';

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: vi.fn() } }));
vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const row = {
  id: 'show-1',
  name: 'Fall Trial',
  organization: 'AKC',
  start_date: '2026-11-07T00:00:00+00:00',
  end_date: '2026-11-08T00:00:00+00:00',
  entry_open_date: '2026-10-01T00:00:00+00:00',
  entry_close_date: '2026-10-25T00:00:00+00:00',
  entry_open_time: '08:00:00',
  entry_close_time: '17:00:00',
} as unknown as Database['public']['Tables']['shows']['Row'];

describe('entry window times on the replicated show', () => {
  it('reads both times from the row', () => {
    const show = rowToShow(row);
    expect(show.entryOpenTime).toBe('08:00:00');
    expect(show.entryCloseTime).toBe('17:00:00');
  });

  it('carries both times onto the DB-shaped row', () => {
    const dbRow = mapReplicatedShowToDbRow(rowToShow(row));
    expect(dbRow.entry_open_time).toBe('08:00:00');
    expect(dbRow.entry_close_time).toBe('17:00:00');
  });
});
