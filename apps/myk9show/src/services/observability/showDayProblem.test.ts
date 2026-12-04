import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const getSession = vi.fn();
const warn = vi.fn();

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getSession: () => getSession() },
  },
}));
vi.mock('@/services/LoggingService', () => ({
  logger: { warn: (...args: unknown[]) => warn(...args) },
}));

import { reportShowDayProblem, showIdOfReplicaScope } from './showDayProblem';

const SHOW = '11111111-2222-4333-8444-555555555555';

describe('reportShowDayProblem (MYK9-2402)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    rpc.mockResolvedValue({ data: 'reported', error: null });
  });

  it('sends the kind and the show to report_show_day_problem', async () => {
    await reportShowDayProblem('score_stuck', SHOW);

    expect(rpc).toHaveBeenCalledWith('report_show_day_problem', {
      p_kind: 'score_stuck',
      p_show_id: SHOW,
    });
  });

  it('sends no show for a platform-level report', async () => {
    await reportShowDayProblem('short_download');

    expect(rpc).toHaveBeenCalledWith('report_show_day_problem', { p_kind: 'short_download' });
  });

  it('sends nothing while nobody is signed in, and says no attempt was made', async () => {
    getSession.mockResolvedValue({ data: { session: null } });

    await expect(reportShowDayProblem('score_stuck', SHOW)).resolves.toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('says an attempt was made once signed in, whether or not the server accepted it', async () => {
    await expect(reportShowDayProblem('score_stuck', SHOW)).resolves.toBe(true);
    rpc.mockResolvedValue({ data: null, error: { message: 'Permission denied' } });
    await expect(reportShowDayProblem('score_stuck', SHOW)).resolves.toBe(true);
    rpc.mockRejectedValue(new Error('Failed to fetch'));
    await expect(reportShowDayProblem('score_stuck', SHOW)).resolves.toBe(true);
  });

  it('says no attempt was made when the session could not be read', async () => {
    getSession.mockRejectedValue(new Error('storage locked'));

    await expect(reportShowDayProblem('score_stuck', SHOW)).resolves.toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('logs an error answer, never throwing', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Permission denied' } });

    await expect(reportShowDayProblem('score_stuck', SHOW)).resolves.toBe(true);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Permission denied'),
      'show-day-problem'
    );
  });

  it('logs a thrown failure, never throwing', async () => {
    rpc.mockRejectedValue(new Error('Failed to fetch'));

    await expect(reportShowDayProblem('short_download')).resolves.toBe(true);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to fetch'),
      'show-day-problem'
    );
  });
});

describe('showIdOfReplicaScope', () => {
  it('returns the scope for a table scoped by show', () => {
    expect(showIdOfReplicaScope('entries', SHOW)).toBe(SHOW);
    expect(showIdOfReplicaScope('trials', SHOW)).toBe(SHOW);
  });

  it('returns nothing for a table scoped by something else, an unscoped download, or a non-id', () => {
    expect(showIdOfReplicaScope('classes', SHOW)).toBeUndefined();
    expect(showIdOfReplicaScope('people', undefined)).toBeUndefined();
    expect(showIdOfReplicaScope('entries', '')).toBeUndefined();
    expect(showIdOfReplicaScope('entries', 'show-1')).toBeUndefined();
  });
});
