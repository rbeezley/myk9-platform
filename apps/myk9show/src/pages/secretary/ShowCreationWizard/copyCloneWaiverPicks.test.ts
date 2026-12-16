import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useWizardStore } from '@/store/wizardStore';
import { copyCloneWaiverPicks, warnCloneWaiversNeedConnection } from './copyCloneWaiverPicks';
import { rememberShowRequiresWaivers } from '@/features/waivers/knownShowWaivers';
import { pickPersistedDraft } from '@/store/wizardStore.draft';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

function row(id: string, title: string, retired: boolean, requiredHere = true) {
  return {
    waiver_id: id,
    retired,
    required_here: requiredHere,
    version_id: `${id}-v`,
    version: 1,
    title,
    body: 'Text.',
    changed_at: '2026-12-02T15:00:00Z',
    changed_by_name: null,
    open_shows: [],
    entries_on_current_version: 0,
  };
}

function clonedFrom(sourceShowId: string | null) {
  // A resumed draft: the clone's hydration state is gone, only the draft's own record remains.
  useWizardStore.setState({
    editBaselineJudgeIds: null,
    cloneSourceShowId: sourceShowId,
    cloneHydration: { status: 'idle', sourceShowId: null, sourceShowName: null },
  });
}

describe('copyCloneWaiverPicks', () => {
  const warning = vi.fn();
  beforeEach(() => {
    rpc.mockReset();
    warning.mockReset();
    window.localStorage.clear();
  });

  it('copies the source show picks that are not retired, and names the retired ones', async () => {
    clonedFrom('source-show');
    rpc.mockImplementation(async (name: string) =>
      name === 'get_club_waiver_library'
        ? {
            data: {
              available: true,
              club_id: 'club-1',
              can_edit_library: true,
              waivers: [
                row('w1', 'Release of liability', false),
                row('w2', 'Old rules', true),
                row('w3', 'Not picked', false, false),
              ],
            },
            error: null,
          }
        : { data: 1, error: null }
    );
    await copyCloneWaiverPicks('new-show', { warning });
    expect(rpc).toHaveBeenCalledWith('get_club_waiver_library', { p_show_id: 'source-show' });
    expect(rpc).toHaveBeenCalledWith('set_show_waivers', {
      p_show_id: 'new-show',
      p_waiver_ids: ['w1'],
    });
    expect(warning).toHaveBeenCalledWith(
      'Old rules was not copied to the new show because it is retired.'
    );
  });

  it('does nothing for a show that was not cloned', async () => {
    clonedFrom(null);
    await copyCloneWaiverPicks('new-show', { warning });
    expect(rpc).not.toHaveBeenCalled();
    expect(warning).not.toHaveBeenCalled();
  });

  it('says so when the copy fails, without failing the save', async () => {
    clonedFrom('source-show');
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });
    await copyCloneWaiverPicks('new-show', { warning });
    expect(warning).toHaveBeenCalledWith(
      'The show was saved, but its club waivers could not be copied from the show you cloned. Pick them in Edit show, Venue & policies.'
    );
  });

  it('offline, warns only when this device knows the source requires waivers', () => {
    clonedFrom('source-show');
    warnCloneWaiversNeedConnection({ warning });
    expect(warning).not.toHaveBeenCalled();
    rememberShowRequiresWaivers('source-show', true);
    warnCloneWaiversNeedConnection({ warning });
    expect(warning).toHaveBeenCalledWith(
      'The show you cloned requires club waivers, and they can only be copied online. Pick them in Edit show, Venue & policies.'
    );
  });
});

describe('cloned draft on this device', () => {
  it('keeps the clone source with the draft written to disk', () => {
    clonedFrom('source-show');
    expect(pickPersistedDraft(useWizardStore.getState()).cloneSourceShowId).toBe('source-show');
  });
});
