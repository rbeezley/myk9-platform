import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const getSession = vi.fn();

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getSession: () => getSession() },
  },
}));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn() } }));

import { reportRefusedScore, type RefusedScoreReport } from './refusedScoreReport';

const REPORT: RefusedScoreReport = {
  mutationId: 'm-1',
  entryId: 'e-1',
  fields: { is_scored: true, result_status: 'qualified', search_time_seconds: 0 },
  reason: 'A Qualified needs a time.',
  failureKind: 'permanent',
};

describe('reportRefusedScore (MYK9-2017)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    rpc.mockResolvedValue({ data: 'reported', error: null });
  });

  it('sends the change, the dog, the score, the reason and the kind', async () => {
    await expect(reportRefusedScore(REPORT)).resolves.toBe('done');

    expect(rpc).toHaveBeenCalledWith('report_refused_score', {
      p_mutation_id: 'm-1',
      p_entry_id: 'e-1',
      p_fields: { is_scored: true, result_status: 'qualified', search_time_seconds: 0 },
      p_reason: 'A Qualified needs a time.',
      p_failure_kind: 'permanent',
    });
  });

  it('leaves the kind out when the queue did not record one', async () => {
    await reportRefusedScore({ ...REPORT, failureKind: undefined });

    expect(rpc.mock.calls[0]?.[1]).not.toHaveProperty('p_failure_kind');
  });

  it('sends nothing while signed out, and asks to be tried again', async () => {
    getSession.mockResolvedValue({ data: { session: null } });

    await expect(reportRefusedScore(REPORT)).resolves.toBe('retry');
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(['42501', '22023', '54000'])('gives up on a %s refusal', async code => {
    rpc.mockResolvedValue({ data: null, error: { code, message: 'no' } });

    await expect(reportRefusedScore(REPORT)).resolves.toBe('done');
  });

  it('tries again later after a network failure or a server hiccup', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(reportRefusedScore(REPORT)).resolves.toBe('retry');

    rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } });
    await expect(reportRefusedScore(REPORT)).resolves.toBe('retry');
  });
});
