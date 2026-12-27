/**
 * MYK9-3185: the entry method and waitlist chosen on the Limits step are written to a NEW show after
 * it saves, only when they differ from the defaults, and a failure is reported, never lost.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const select = vi.fn();
const update = vi.fn();
const eq = vi.fn();
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ update: (...args: unknown[]) => update(...args) }) },
}));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn() } }));

import { useWizardStore } from '@/store/wizardStore';
import {
  saveAndReportEntryAcceptance,
  warnEntryAcceptanceNeedsConnection,
} from '../saveWizardEntryAcceptance';

const notifications = { warning: vi.fn() };
const syncTable = vi.fn();
const invalidateQueries = vi.fn();
const refresh = { queryClient: { invalidateQueries } as never, syncTable };

beforeEach(() => {
  vi.clearAllMocks();
  syncTable.mockResolvedValue(undefined);
  select.mockResolvedValue({ data: [{ id: 'show-1' }], error: null });
  eq.mockReturnValue({ select });
  update.mockReturnValue({ eq });
  useWizardStore.setState({
    editBaselineJudgeIds: null,
    entryAcceptance: { entryMethod: 'random_draw', allowWaitlists: true, waitlistLimit: 12 },
  });
});

describe('saveAndReportEntryAcceptance', () => {
  it('writes the waitlist and the method as two writes, then refreshes the show everywhere', async () => {
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(update).toHaveBeenNthCalledWith(1, { allow_waitlist: true, waitlist_limit: 12 });
    expect(update).toHaveBeenNthCalledWith(2, { entry_method: 'random_draw' });
    expect(eq).toHaveBeenCalledWith('id', 'show-1');
    expect(notifications.warning).not.toHaveBeenCalled();
    expect(syncTable).toHaveBeenCalledWith('shows');
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['waitlist-settings', 'show-1'] });
  });

  it('writes the draw period end with the method and the held day on its own (MYK9-3270)', async () => {
    useWizardStore.setState({
      entryAcceptance: {
        entryMethod: 'random_draw',
        allowWaitlists: false,
        waitlistLimit: null,
        drawCloseDate: '2027-03-01',
        drawCloseTime: '18:00',
        drawHeldOn: '2027-03-02',
      },
    });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(update).toHaveBeenNthCalledWith(1, {
      entry_method: 'random_draw',
      draw_close_date: '2027-03-01',
      draw_close_time: '18:00',
    });
    expect(update).toHaveBeenNthCalledWith(2, { draw_held_on: '2027-03-02' });
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('draw dates typed and then abandoned by choosing first received are never written', async () => {
    useWizardStore.setState({
      entryAcceptance: {
        entryMethod: 'first_received',
        allowWaitlists: false,
        waitlistLimit: null,
        drawCloseDate: '2027-03-01',
        drawHeldOn: '2027-03-02',
      },
    });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(update).not.toHaveBeenCalled();
  });

  it('a short draw window refuses only the method: the waitlist is kept and the database says why', async () => {
    select.mockResolvedValueOnce({ data: [{ id: 'show-1' }], error: null }).mockResolvedValueOnce({
      data: null,
      error: {
        code: '22023',
        message: 'A random draw needs entries open for at least 7 days before the draw.',
      },
    });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(update).toHaveBeenNthCalledWith(1, { allow_waitlist: true, waitlist_limit: 12 });
    expect(notifications.warning).toHaveBeenCalledWith(
      expect.stringContaining('A random draw needs entries open for at least 7 days')
    );
    expect(syncTable).toHaveBeenCalledWith('shows');
  });

  it('a random draw with waitlists off writes only the method', async () => {
    useWizardStore.setState({
      entryAcceptance: { entryMethod: 'random_draw', allowWaitlists: false, waitlistLimit: null },
    });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ entry_method: 'random_draw' });
  });

  it('a refused waitlist write on a first received show refreshes nothing and says so once', async () => {
    useWizardStore.setState({
      entryAcceptance: { entryMethod: 'first_received', allowWaitlists: true, waitlistLimit: null },
    });
    select.mockResolvedValue({ data: [], error: null });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(syncTable).not.toHaveBeenCalled();
    expect(invalidateQueries).not.toHaveBeenCalled();
    const message = notifications.warning.mock.calls[0]![0] as string;
    expect(message.match(/under Waitlist & draw/g)).toHaveLength(1);
  });

  it('a size typed and then abandoned by turning waitlists off is not a choice', async () => {
    useWizardStore.setState({
      entryAcceptance: { entryMethod: 'first_received', allowWaitlists: false, waitlistLimit: 12 },
    });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(update).not.toHaveBeenCalled();
  });

  it('writes nothing when the secretary left the defaults', async () => {
    useWizardStore.setState({
      entryAcceptance: {
        entryMethod: 'first_received',
        allowWaitlists: false,
        waitlistLimit: null,
      },
    });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(update).not.toHaveBeenCalled();
  });

  it('never writes from an edit draft (Add trials / Add classes)', async () => {
    useWizardStore.setState({ editBaselineJudgeIds: ['j1'] });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(update).not.toHaveBeenCalled();
  });

  it('says where to set it when the write is refused', async () => {
    select.mockResolvedValue({ data: [], error: null });
    await saveAndReportEntryAcceptance('show-1', notifications, refresh);
    expect(notifications.warning).toHaveBeenCalledWith(
      expect.stringContaining('under Waitlist & draw')
    );
  });
});

describe('warnEntryAcceptanceNeedsConnection', () => {
  it('warns offline when something was chosen', () => {
    warnEntryAcceptanceNeedsConnection(notifications);
    expect(notifications.warning).toHaveBeenCalledWith(
      expect.stringContaining('need a connection')
    );
  });

  it('stays quiet for the defaults', () => {
    useWizardStore.setState({ entryAcceptance: undefined });
    warnEntryAcceptanceNeedsConnection(notifications);
    expect(notifications.warning).not.toHaveBeenCalled();
  });
});
