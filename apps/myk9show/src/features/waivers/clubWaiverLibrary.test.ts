import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  editWarningText,
  fetchClubWaiverLibrary,
  waiverStatusLine,
  type LibraryWaiver,
} from './clubWaiverLibrary';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

function waiver(overrides: Partial<LibraryWaiver> = {}): LibraryWaiver {
  return {
    waiverId: 'w1',
    retired: false,
    requiredHere: true,
    versionId: 'v3',
    version: 3,
    title: 'Release of liability',
    body: 'Text.',
    changedAt: '2026-12-02T15:00:00Z',
    changedByName: 'Laura M',
    openShows: ['Topeka Scent Work Trial', 'Topeka Winter Trial'],
    entriesOnCurrentVersion: 41,
    ...overrides,
  };
}

describe('editWarningText', () => {
  it("states Richard's approved wording for entries left on the current version", () => {
    expect(editWarningText(waiver())).toBe(
      'Saving changes what new entrants see at both open shows that require this waiver (Topeka Scent Work Trial, Topeka Winter Trial). 41 existing entries will continue to have only version 3 on file. They will not be asked to accept version 4.'
    );
  });

  it('words one show and one entry in the singular', () => {
    expect(
      editWarningText(waiver({ openShows: ['Topeka Trial'], entriesOnCurrentVersion: 1 }))
    ).toBe(
      'Saving changes what new entrants see at the open show that requires this waiver (Topeka Trial). 1 existing entry will continue to have only version 3 on file. It will not be asked to accept version 4.'
    );
  });

  it('names at most three shows and leaves out the entries line when none are on file', () => {
    expect(
      editWarningText(waiver({ openShows: ['A', 'B', 'C', 'D', 'E'], entriesOnCurrentVersion: 0 }))
    ).toBe(
      'Saving changes what new entrants see at all 5 open shows that require this waiver (A, B, C and 2 more).'
    );
  });

  it('says when no open show uses the waiver', () => {
    expect(editWarningText(waiver({ openShows: [], entriesOnCurrentVersion: 0 }))).toBe(
      'No open show requires this waiver, so saving changes only what shows that pick it later ask for.'
    );
  });
});

describe('waiverStatusLine', () => {
  it('says who changed it and where it is required', () => {
    expect(waiverStatusLine(waiver(), new Date('2026-12-15T12:00:00Z'))).toBe(
      'Changed Dec 2 by Laura M. Required at 2 open shows.'
    );
  });

  it('says Added for a first version that no open show uses', () => {
    expect(
      waiverStatusLine(
        waiver({ version: 1, openShows: [], changedByName: null }),
        new Date('2026-12-15T12:00:00Z')
      )
    ).toBe('Added Dec 2. Not used by any open show.');
  });
});

describe('fetchClubWaiverLibrary', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('maps the server payload', async () => {
    rpc.mockResolvedValue({
      data: {
        available: true,
        club_id: 'club-1',
        can_edit_library: true,
        waivers: [
          {
            waiver_id: 'w1',
            retired: false,
            required_here: true,
            version_id: 'v3',
            version: 3,
            title: 'Release of liability',
            body: 'Text.',
            changed_at: '2026-12-02T15:00:00Z',
            changed_by_name: 'Laura M',
            open_shows: ['Topeka Trial'],
            entries_on_current_version: '41',
          },
        ],
      },
      error: null,
    });
    const library = await fetchClubWaiverLibrary('show-1');
    expect(rpc).toHaveBeenCalledWith('get_club_waiver_library', { p_show_id: 'show-1' });
    expect(library).toEqual({
      available: true,
      clubId: 'club-1',
      canEditLibrary: true,
      waivers: [waiver({ openShows: ['Topeka Trial'] })],
    });
  });

  it('reads a missing function as not available yet, and throws any other failure', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'not found' } });
    await expect(fetchClubWaiverLibrary('show-1')).resolves.toMatchObject({ available: false });
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'no' } });
    await expect(fetchClubWaiverLibrary('show-1')).rejects.toMatchObject({ code: '42501' });
  });
});
