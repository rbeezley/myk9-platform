import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useWizardStore } from '@/store/wizardStore';
import { rememberShowRequiresWaivers } from '@/features/waivers/knownShowWaivers';
import { copyCloneShowSettings, warnCloneSettingsNeedConnection } from './copyCloneShowSettings';

interface Write {
  table: string;
  op: 'update' | 'upsert';
  payload: Record<string, unknown>;
  showId?: unknown;
}

const db = vi.hoisted(() => ({
  writes: [] as Write[],
  sourceRow: null as Record<string, unknown> | null,
  sourceError: null as unknown,
  visibilityRow: null as Record<string, unknown> | null,
  dayOfError: null as unknown,
  upsertError: null as unknown,
  /** An UPDATE row security filters out: no error from PostgREST, and no row back. */
  updateFiltered: false,
}));

const rpc = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => {
  function from(table: string) {
    const state: { op?: 'update' | 'upsert'; payload?: Record<string, unknown>; id?: unknown } = {};
    const result = () => {
      if (state.op === 'update') {
        db.writes.push({ table, op: 'update', payload: state.payload!, showId: state.id });
        const dayOf = 'accepts_day_of_entries' in state.payload!;
        if (db.updateFiltered) {
          return { data: null, error: { code: 'PGRST116', message: 'no row' } };
        }
        return {
          data: dayOf && db.dayOfError ? null : { id: state.id },
          error: dayOf ? db.dayOfError : null,
        };
      }
      if (table === 'shows') return { data: db.sourceRow, error: db.sourceError };
      return { data: db.visibilityRow, error: null };
    };
    const chain = {
      select: () => chain,
      eq: (_column: string, value: unknown) => {
        state.id = value;
        return chain;
      },
      update: (payload: Record<string, unknown>) => {
        state.op = 'update';
        state.payload = payload;
        return chain;
      },
      upsert: async (payload: Record<string, unknown>) => {
        db.writes.push({ table, op: 'upsert', payload });
        return { error: db.upsertError };
      },
      single: async () => result(),
      maybeSingle: async () => result(),
    };
    return chain;
  }
  return {
    supabase: {
      from,
      rpc,
      auth: { getSession: async () => ({ data: { session: { user: { id: 'secretary-1' } } } }) },
    },
  };
});

const SOURCE = {
  club_id: 'club-1',
  location: 'Heartland Park',
  venue_wifi_network: 'ParkGuest',
  venue_wifi_password: 'dogs2026',
  withdrawal_retention_type: 'percent',
  withdrawal_retention_value: 10,
  withdrawal_policy_notes: null,
  withdrawal_policy_text: null,
  accepts_day_of_entries: false,
  allow_class_changes_after_close: true,
  allow_same_day_move_ups: false,
  uses_device_scoring: true,
  uses_paper_packet: true,
  uses_volunteers: false,
};

function clonedDraft(sourceShowId: string | null, location = 'Heartland Park') {
  useWizardStore.setState({
    editBaselineJudgeIds: null,
    cloneSourceShowId: sourceShowId,
    show: { ...useWizardStore.getState().show, clubId: 'club-1', location },
  });
}

const refresh = {
  syncTable: vi.fn(async () => undefined),
  queryClient: { invalidateQueries: vi.fn(async () => undefined) },
};
const deps = refresh as unknown as Parameters<typeof copyCloneShowSettings>[2];

describe('copyCloneShowSettings (MYK9-3271)', () => {
  const warning = vi.fn();
  beforeEach(() => {
    db.writes = [];
    db.sourceRow = { ...SOURCE };
    db.sourceError = null;
    db.visibilityRow = null;
    db.dayOfError = null;
    db.upsertError = null;
    db.updateFiltered = false;
    refresh.syncTable.mockClear();
    refresh.queryClient.invalidateQueries.mockClear();
    rpc.mockReset();
    rpc.mockResolvedValue({ data: { available: false }, error: null });
    warning.mockReset();
    window.localStorage.clear();
  });

  it('writes the source settings onto the new show, then copies the waivers', async () => {
    clonedDraft('source-show');
    db.visibilityRow = { self_checkin_enabled: false, results_private: true };
    await copyCloneShowSettings('new-show', { warning }, deps);

    expect(db.writes).toEqual([
      {
        table: 'shows',
        op: 'update',
        showId: 'new-show',
        payload: {
          venue_wifi_network: 'ParkGuest',
          venue_wifi_password: 'dogs2026',
          withdrawal_retention_type: 'percent',
          withdrawal_retention_value: 10,
          withdrawal_policy_notes: null,
          withdrawal_policy_text: null,
          allow_class_changes_after_close: true,
          allow_same_day_move_ups: false,
          uses_device_scoring: true,
          uses_paper_packet: true,
          uses_volunteers: false,
        },
      },
      {
        table: 'show_visibility_settings',
        op: 'upsert',
        payload: {
          show_id: 'new-show',
          self_checkin_enabled: false,
          results_private: true,
          updated_by: 'secretary-1',
        },
      },
    ]);
    expect(rpc).toHaveBeenCalledWith('get_club_waiver_library', { p_show_id: 'source-show' });
    expect(warning).not.toHaveBeenCalled();
    // The replica and cached reads catch up, so the switches and flyer show the copied values.
    expect(refresh.syncTable).toHaveBeenCalledWith('shows');
    expect(refresh.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['day-of-entry-settings', 'new-show'],
    });
  });

  it('names only the part that failed when the privacy copy is refused, and still copies day-of', async () => {
    clonedDraft('source-show');
    db.sourceRow = { ...SOURCE, accepts_day_of_entries: true };
    db.visibilityRow = { self_checkin_enabled: true, results_private: true };
    db.upsertError = { code: '42501', message: 'denied' };
    await copyCloneShowSettings('new-show', { warning }, deps);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith(
      "Self check-in and results privacy could not be copied from the show you cloned, so this show's results are not private yet. Set them in Edit show, Venue, rules & features."
    );
    expect(db.writes.map(write => write.payload)).toContainEqual({ accepts_day_of_entries: true });
  });

  it('does not copy the Wi-Fi to a show saved at another venue', async () => {
    clonedDraft('source-show', 'Tulsa Fairgrounds');
    await copyCloneShowSettings('new-show', { warning }, deps);
    expect(db.writes[0]?.payload).toMatchObject({
      venue_wifi_network: null,
      venue_wifi_password: null,
    });
  });

  it('turns day-of entries on in their own write', async () => {
    clonedDraft('source-show');
    db.sourceRow = { ...SOURCE, accepts_day_of_entries: true };
    await copyCloneShowSettings('new-show', { warning }, deps);
    expect(db.writes.at(-1)).toEqual({
      table: 'shows',
      op: 'update',
      showId: 'new-show',
      payload: { accepts_day_of_entries: true },
    });
    expect(warning).not.toHaveBeenCalled();
  });

  it('says why when the database refuses day-of entries for this close', async () => {
    clonedDraft('source-show');
    db.sourceRow = { ...SOURCE, accepts_day_of_entries: true };
    db.dayOfError = { code: '23514', message: 'refused', hint: 'close_not_event_day' };
    await copyCloneShowSettings('new-show', { warning }, deps);
    expect(warning).toHaveBeenCalledWith(
      'Day-of entries were on for the show you cloned, but not for this one yet. Day-of entries need entries to close on the first trial day. Change the closing date in Entry Period, under Basic Info, first. Then turn them on in Edit show, Venue, rules & features.'
    );
  });

  it('says so when the copy fails, and still copies the waivers', async () => {
    clonedDraft('source-show');
    db.sourceError = { code: 'XX000', message: 'boom' };
    await copyCloneShowSettings('new-show', { warning }, deps);
    expect(db.writes).toEqual([]);
    expect(warning).toHaveBeenCalledWith(
      'The show was saved, but its venue and policy settings could not be copied from the show you cloned. Set them in Edit show, Venue, rules & features.'
    );
    expect(rpc).toHaveBeenCalledWith('get_club_waiver_library', { p_show_id: 'source-show' });
  });

  it('treats an update that saved no row as a failed copy', async () => {
    clonedDraft('source-show');
    db.updateFiltered = true;
    await copyCloneShowSettings('new-show', { warning }, deps);
    expect(warning).toHaveBeenCalledWith(
      'The show was saved, but its venue and policy settings could not be copied from the show you cloned. Set them in Edit show, Venue, rules & features.'
    );
  });

  it('still copies results privacy when the shows update is refused', async () => {
    clonedDraft('source-show');
    db.updateFiltered = true;
    db.visibilityRow = { self_checkin_enabled: true, results_private: true };
    await copyCloneShowSettings('new-show', { warning }, deps);
    expect(db.writes.at(-1)).toMatchObject({
      table: 'show_visibility_settings',
      payload: { results_private: true },
    });
  });

  it('does nothing for a show that was not cloned', async () => {
    clonedDraft(null);
    await copyCloneShowSettings('new-show', { warning }, deps);
    expect(db.writes).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('warnCloneSettingsNeedConnection', () => {
  const warning = vi.fn();
  beforeEach(() => {
    warning.mockReset();
    window.localStorage.clear();
  });

  it('offline, says the settings (and known waivers) can only be copied online', () => {
    clonedDraft('source-show');
    warnCloneSettingsNeedConnection({ warning });
    expect(warning).toHaveBeenLastCalledWith(
      'The venue and policy settings of the show you cloned can only be copied online. Set them in Edit show, Venue, rules & features.'
    );
    rememberShowRequiresWaivers('source-show', true);
    warnCloneSettingsNeedConnection({ warning });
    expect(warning).toHaveBeenLastCalledWith(
      'The venue and policy settings and club waivers of the show you cloned can only be copied online. Set them in Edit show, Venue, rules & features.'
    );
  });

  it('stays quiet for an edit of an existing show and for a show that was not cloned', () => {
    clonedDraft('source-show');
    warnCloneSettingsNeedConnection({ warning }, { showId: 'existing' });
    clonedDraft(null);
    warnCloneSettingsNeedConnection({ warning });
    expect(warning).not.toHaveBeenCalled();
  });
});
