import { createDatabaseError } from '@/services/database/databaseError';
import { describe, expect, it, vi, beforeEach } from 'vitest';

const { mockSelect, mockFrom, mockEq, mockOr } = vi.hoisted(() => {
  const mockSelect = vi.fn();
  const mockFrom = vi.fn();
  const mockEq = vi.fn();
  const mockOr = vi.fn();
  return { mockSelect, mockFrom, mockEq, mockOr };
});

// The real helper, not a local copy: a file-local factory beats the global
// mock, and a hand-written stand-in drifts from production (MYK9-181, guarded
// by services/database/__tests__/noLocalDatabaseErrorMocks.test.ts).
vi.mock('../supabaseClient', () => ({
  supabase: { from: mockFrom },
  createDatabaseError,
}));

import { postgrestGetPublicShows } from './reads.postgrest';
import { mapDatabaseToShow } from '@/services/mappers/showMappers';

/**
 * Guests do not have a replication store, so `useBrowseShowsData` serves the
 * /shows list from `postgrestGetPublicShows` instead. That query originally
 * selected `*, club:clubs(...)` and embedded no trials at all, so
 * `mapDatabaseToShow` saw `trials: []`, fell back to `[organization]` for
 * `show.events`, and every discipline filter on /shows returned zero results
 * for every signed-out visitor. The embed is load-bearing for that filter.
 */
describe('postgrestGetPublicShows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const chain = {
      select: mockSelect,
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      eq: mockEq.mockReturnThis(),
      or: mockOr.mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    mockSelect.mockReturnValue(chain);
    mockFrom.mockReturnValue(chain);
  });

  // MYK9-952: seed-demo fixture shows stay published for the E2E specs, so the
  // signed-out list must leave out every show a demo club hosts. The club embed
  // is !inner, so the embed filter drops the row rather than nulling `club`.
  // MYK9-1008 made shows.club_id NOT NULL, so no clubless show needs the OR
  // branch the LEFT embed once required.
  it('leaves out shows hosted by a demo club (MYK9-952)', async () => {
    await postgrestGetPublicShows();

    const select = mockSelect.mock.calls[0]?.[0] as string;
    expect(select).toMatch(/club:clubs!inner\s*\(/);
    expect(mockEq).toHaveBeenCalledWith('club.is_demo', false);
    // The only OR is the status rule; none reaches into the club embed.
    expect(mockOr.mock.calls).toEqual([
      [
        'status.in.(published,upcoming,in_progress,completed),and(status.eq.cancelled,first_public_at.not.is.null)',
      ],
    ]);
  });

  it('embeds trials so the discipline filter has a source', async () => {
    await postgrestGetPublicShows();

    const select = mockSelect.mock.calls[0]?.[0] as string;
    expect(select).toMatch(/trials\s*\(/);
    expect(select).toContain('trial_type');
  });

  it('embeds each trial timezone so Browse labels use the show zone (MYK9-714)', async () => {
    await postgrestGetPublicShows();

    const select = mockSelect.mock.calls[0]?.[0] as string;
    const trialsEmbed = /trials\s*\(([^)]*)\)/.exec(select)?.[1] ?? '';
    expect(trialsEmbed.split(',').map(column => column.trim())).toContain('timezone');
  });

  it('produces a discipline-bearing events array end to end', async () => {
    const chain = {
      select: mockSelect,
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: [
          {
            id: 'show-1',
            name: 'Heartland',
            organization: 'AKC',
            start_date: '2026-10-24',
            end_date: '2026-10-25',
            trials: [{ id: 't1', trial_type: 'scent_work' }],
          },
        ],
        error: null,
      }),
    };
    mockSelect.mockReturnValue(chain);
    mockFrom.mockReturnValue(chain);

    const { data } = await postgrestGetPublicShows();
    const show = mapDatabaseToShow(data[0] as Parameters<typeof mapDatabaseToShow>[0]);

    // MYK9-807: `events` now runs through `formatTrialTypeLabel`, so a raw
    // trial_type token like 'scent_work' surfaces as its display label
    // ('Scent Work') rather than passing through verbatim — the same fix that
    // stops a raw 'SCENT_WORK' key reaching a signed-out /shows card.
    expect(show.events).toEqual(['Scent Work']);
    expect(show.events).not.toEqual(['AKC']);
  });
});
