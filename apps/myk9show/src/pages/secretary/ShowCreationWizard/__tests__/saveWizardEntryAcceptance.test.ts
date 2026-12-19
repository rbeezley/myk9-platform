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

beforeEach(() => {
  vi.clearAllMocks();
  select.mockResolvedValue({ data: [{ id: 'show-1' }], error: null });
  eq.mockReturnValue({ select });
  update.mockReturnValue({ eq });
  useWizardStore.setState({
    editBaselineJudgeIds: null,
    entryAcceptance: { entryMethod: 'random_draw', allowWaitlists: true, waitlistLimit: 12 },
  });
});

describe('saveAndReportEntryAcceptance', () => {
  it('writes the method, the waitlist switch and its size to the new show', async () => {
    await saveAndReportEntryAcceptance('show-1', notifications);
    expect(update).toHaveBeenCalledWith({
      entry_method: 'random_draw',
      allow_waitlist: true,
      waitlist_limit: 12,
    });
    expect(eq).toHaveBeenCalledWith('id', 'show-1');
    expect(notifications.warning).not.toHaveBeenCalled();
  });

  it('drops the size when waitlists are off', async () => {
    useWizardStore.setState({
      entryAcceptance: { entryMethod: 'first_received', allowWaitlists: false, waitlistLimit: 12 },
    });
    await saveAndReportEntryAcceptance('show-1', notifications);
    expect(update).toHaveBeenCalledWith({
      entry_method: 'first_received',
      allow_waitlist: false,
      waitlist_limit: null,
    });
  });

  it('writes nothing when the secretary left the defaults', async () => {
    useWizardStore.setState({
      entryAcceptance: {
        entryMethod: 'first_received',
        allowWaitlists: false,
        waitlistLimit: null,
      },
    });
    await saveAndReportEntryAcceptance('show-1', notifications);
    expect(update).not.toHaveBeenCalled();
  });

  it('never writes from an edit draft (Add trials / Add classes)', async () => {
    useWizardStore.setState({ editBaselineJudgeIds: ['j1'] });
    await saveAndReportEntryAcceptance('show-1', notifications);
    expect(update).not.toHaveBeenCalled();
  });

  it('says where to set it when the write is refused', async () => {
    select.mockResolvedValue({ data: [], error: null });
    await saveAndReportEntryAcceptance('show-1', notifications);
    expect(notifications.warning).toHaveBeenCalledWith(
      expect.stringContaining('Waitlist & draw tab')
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
