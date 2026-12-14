/**
 * MYK9-3043: judge-day limits are written for each scheduled judge and day after a new show
 * saves (also when only the official grants failed), a failed one is reported, and an edit
 * draft never writes them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const setJudgeDayCapacity = vi.fn();
vi.mock('@/services/database/judges/judgeDayCapacity', () => ({
  setJudgeDayCapacity: (...args: unknown[]) => setJudgeDayCapacity(...args),
}));

import { useWizardStore } from '@/store/wizardStore';
import {
  saveAndReportJudgeDayLimits,
  warnJudgeDayLimitsNeedConnection,
} from '../saveWizardJudgeDayLimits';

const trials = [
  {
    id: 't1',
    trialDate: '2026-02-19',
    eventNumber: '1',
    classes: [{ templateId: 't', judgeId: 'j1', customizations: {} }],
  },
  {
    id: 't2',
    trialDate: '2026-02-20',
    eventNumber: '2',
    classes: [{ templateId: 't', judgeId: 'j1', customizations: {} }],
  },
];

beforeEach(() => {
  setJudgeDayCapacity.mockReset().mockResolvedValue(undefined);
  useWizardStore.setState({
    editBaselineJudgeIds: null,
    judgeDayLimits: { 'j1|2026-02-19': 120, 'j1|2026-02-20': 240, 'j9|2026-02-19': 5 },
  });
});

describe('saveAndReportJudgeDayLimits', () => {
  it('writes each live judge-day limit and ignores one for a judge not on that day', async () => {
    const warning = vi.fn();
    await saveAndReportJudgeDayLimits('show-1', trials, { warning });
    expect(setJudgeDayCapacity).toHaveBeenCalledTimes(2);
    expect(setJudgeDayCapacity).toHaveBeenCalledWith('show-1', 'j1', '2026-02-19', 120);
    expect(setJudgeDayCapacity).toHaveBeenCalledWith('show-1', 'j1', '2026-02-20', 240);
    expect(warning).not.toHaveBeenCalled();
  });

  it('tells the secretary which limits to set in Show Desk when a write fails', async () => {
    setJudgeDayCapacity.mockRejectedValueOnce(new Error('offline'));
    const warning = vi.fn();
    await saveAndReportJudgeDayLimits('show-1', trials, { warning });
    expect(warning).toHaveBeenCalledWith(
      expect.stringMatching(/1 of 2 judge entry limits.*Show Desk: Judge Thu Feb 19: 120/)
    );
  });

  it('names each limit that needs a connection when created offline', () => {
    const warning = vi.fn();
    warnJudgeDayLimitsNeedConnection(trials, { warning });
    expect(warning).toHaveBeenCalledWith(
      expect.stringMatching(/need a connection.*Judge Thu Feb 19: 120; Judge Fri Feb 20: 240/)
    );
  });
});

describe('saveAndReportJudgeDayLimits in an edit draft', () => {
  it('writes nothing, so a parked new-show draft never changes an existing show', async () => {
    useWizardStore.setState({ editBaselineJudgeIds: ['j1'] });
    const warning = vi.fn();
    await saveAndReportJudgeDayLimits('existing-show', trials, { warning });
    expect(setJudgeDayCapacity).not.toHaveBeenCalled();
    expect(warning).not.toHaveBeenCalled();
  });
});

describe('warnJudgeDayLimitsNeedConnection', () => {
  it('warns offline for a new show with limits, and stays quiet for an edit draft', () => {
    const warning = vi.fn();
    warnJudgeDayLimitsNeedConnection(trials, { warning });
    expect(warning).toHaveBeenCalledTimes(1);
    useWizardStore.setState({ editBaselineJudgeIds: [] });
    warnJudgeDayLimitsNeedConnection(trials, { warning });
    expect(warning).toHaveBeenCalledTimes(1);
  });
});
