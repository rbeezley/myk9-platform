import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setShortReplicaReporter, type ShortReplicaObservation } from '@myk9/replication';
import { reportShortReplica, resetShortReplicaReportsForTests } from './shortReplicaAlert';
import { reportShowDayProblem } from './showDayProblem';

vi.mock('./showDayProblem', async importOriginal => ({
  ...(await importOriginal<typeof import('./showDayProblem')>()),
  reportShowDayProblem: vi.fn(),
}));

const rpc = vi.fn();
const getSession = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getSession: () => getSession() },
  },
}));

const SHOW = '11111111-2222-4333-8444-555555555555';

const captureMessage = vi.fn();
const scopeApi = {
  setLevel: vi.fn(),
  setTag: vi.fn(),
  setFingerprint: vi.fn(),
  setContext: vi.fn(),
};

vi.mock('@sentry/react', () => ({
  withScope: (fn: (scope: unknown) => void) => fn(scopeApi),
  captureMessage: (...args: unknown[]) => captureMessage(...args),
}));

const shortOf = (tableName: string, scope: string | undefined, deviceCount = 1) => ({
  tableName,
  scope,
  serverCount: 3,
  deviceCount,
});
const short = (
  tableName: string,
  scope: string | undefined,
  deviceCount = 1
): ShortReplicaObservation => ({
  tableName,
  scope,
  short: shortOf(tableName, scope, deviceCount),
});
const whole = (tableName: string, scope: string | undefined): ShortReplicaObservation => ({
  tableName,
  scope,
  short: null,
});

describe('reportShortReplica (MYK9-2254)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetShortReplicaReportsForTests();
    vi.mocked(reportShowDayProblem).mockResolvedValue(true);
    setShortReplicaReporter(null);
  });

  it('sends one event naming the table, scope, server count and device count', () => {
    reportShortReplica(short('trials', 'show-1'));

    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(scopeApi.setContext).toHaveBeenCalledWith('short_replica', {
      table: 'trials',
      scope: 'show-1',
      serverCount: 3,
      deviceCount: 1,
    });
    expect(scopeApi.setTag).toHaveBeenCalledWith('replication_table', 'trials');
    expect(scopeApi.setTag).toHaveBeenCalledWith('replication_scope', 'show-1');
  });

  it('does not send again on every pass while the device stays short', () => {
    reportShortReplica(short('trials', 'show-1'));
    reportShortReplica(short('trials', 'show-1', 2));
    reportShortReplica(short('trials', 'show-1'));

    expect(captureMessage).toHaveBeenCalledTimes(1);
  });

  it('keeps A silent when another table B completes whole in between', () => {
    reportShortReplica(short('trials', 'show-1'));
    reportShortReplica(whole('classes', 'trial-1'));
    reportShortReplica(whole('trials', 'show-2'));
    reportShortReplica(short('trials', 'show-1'));

    expect(captureMessage).toHaveBeenCalledTimes(1);
  });

  it('reports again after that table and scope was whole: short, whole, short is two events', () => {
    reportShortReplica(short('trials', 'show-1'));
    reportShortReplica(whole('trials', 'show-1'));
    reportShortReplica(short('trials', 'show-1'));

    expect(captureMessage).toHaveBeenCalledTimes(2);
  });

  it('re-arms an unscoped table the same way', () => {
    reportShortReplica(short('armbands', undefined));
    reportShortReplica(short('armbands', undefined));
    reportShortReplica(whole('armbands', undefined));
    reportShortReplica(short('armbands', undefined));

    expect(captureMessage).toHaveBeenCalledTimes(2);
  });

  it('reports a second scope of the same table once, separately', () => {
    reportShortReplica(short('trials', 'show-1'));
    reportShortReplica(short('trials', 'show-2'));
    reportShortReplica(short('trials', 'show-2'));

    expect(captureMessage).toHaveBeenCalledTimes(2);
  });

  it('reports a short download to the operator with the show when the scope is a show id (MYK9-2402)', () => {
    reportShortReplica(short('entries', SHOW));

    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
    expect(reportShowDayProblem).toHaveBeenCalledWith('short_download', SHOW);
  });

  it('reports with no show when the download is unscoped or scoped by something else', () => {
    reportShortReplica(short('people', undefined));
    reportShortReplica(short('classes', SHOW));

    expect(reportShowDayProblem).toHaveBeenNthCalledWith(1, 'short_download', undefined);
    expect(reportShowDayProblem).toHaveBeenNthCalledWith(2, 'short_download', undefined);
  });

  it('tells the operator again when the download was whole in between', () => {
    reportShortReplica(short('entries', SHOW));
    reportShortReplica(whole('entries', SHOW));
    reportShortReplica(short('entries', SHOW));

    expect(reportShowDayProblem).toHaveBeenCalledTimes(2);
  });

  it('reports to the operator once per incident, like the Sentry event, with no retry', () => {
    reportShortReplica(short('entries', SHOW));
    reportShortReplica(short('entries', SHOW, 2));
    reportShortReplica(short('entries', SHOW));

    expect(reportShowDayProblem).toHaveBeenCalledTimes(1);
  });

  it('tells the operator on the first signed-in pass when the download was short before sign-in', async () => {
    const actual = await vi.importActual<typeof import('./showDayProblem')>('./showDayProblem');
    vi.mocked(reportShowDayProblem).mockImplementation(actual.reportShowDayProblem);
    rpc.mockResolvedValue({ data: 'reported', error: null });
    getSession.mockResolvedValue({ data: { session: null } });

    reportShortReplica(short('entries', SHOW));
    await vi.waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(rpc).not.toHaveBeenCalled();

    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    reportShortReplica(short('entries', SHOW));
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc).toHaveBeenCalledWith('report_show_day_problem', {
      p_kind: 'short_download',
      p_show_id: SHOW,
    });

    // The signed-in attempt was the one report: later passes neither retry nor re-send Sentry.
    reportShortReplica(short('entries', SHOW));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(captureMessage).toHaveBeenCalledTimes(1);
  });

  it('sends nothing for a whole download', () => {
    reportShortReplica(whole('entries', SHOW));
    expect(reportShowDayProblem).not.toHaveBeenCalled();
    reportShortReplica(whole('trials', 'show-1'));
    expect(captureMessage).not.toHaveBeenCalled();
  });
});
