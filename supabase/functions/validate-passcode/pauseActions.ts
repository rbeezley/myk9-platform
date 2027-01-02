/** MYK9-3917: 'open-connection' opens the secretary's own connection while the brake is on. */
export type PauseAction = 'pause-status' | 'lift-pause' | 'open-connection';

export function isPauseAction(value: unknown): value is PauseAction {
  return value === 'pause-status' || value === 'lift-pause' || value === 'open-connection';
}

const ACTION_RPC = {
  'lift-pause': 'lift_passcode_pause',
  'open-connection': 'open_passcode_connection',
} as const;

interface RpcResult {
  data: unknown;
  error: unknown;
}

export interface PauseActionArgs {
  action: PauseAction;
  showId: unknown;
  network: string;
  /** The signed-in, non-anonymous caller; null otherwise. */
  getUserId: () => Promise<string | null>;
  /** Runs with the caller's own token. */
  canManage: (showId: string) => Promise<RpcResult>;
  /** Runs as service role. */
  serviceRpc: (name: string, args: Record<string, unknown>) => Promise<RpcResult>;
  logError: (message: string, error?: unknown) => void;
}

export interface PauseActionResponse {
  status: number;
  body: Record<string, unknown>;
}

const UNAVAILABLE: PauseActionResponse = { status: 500, body: { error: 'pause_unavailable' } };

export async function handlePauseAction(args: PauseActionArgs): Promise<PauseActionResponse> {
  if (typeof args.showId !== 'string' || !args.showId) {
    return { status: 400, body: { error: 'showId is required' } };
  }
  const showId = args.showId;

  const userId = await args.getUserId();
  if (!userId) return { status: 401, body: { error: 'sign_in_required' } };

  const allowed = await args.canManage(showId);
  if (allowed.error) {
    args.logError('Passcode pause permission check failed', allowed.error);
    return UNAVAILABLE;
  }
  if (allowed.data !== true) return { status: 403, body: { error: 'not_allowed' } };

  let result: string | null = null;
  if (args.action !== 'pause-status') {
    const acted = await args.serviceRpc(ACTION_RPC[args.action], {
      p_show_id: showId,
      p_network: args.network,
      p_user_id: userId,
    });
    if (acted.error) {
      args.logError(`Passcode ${args.action} failed`, acted.error);
      return UNAVAILABLE;
    }
    result = String(acted.data);
  }

  const status = await args.serviceRpc('passcode_pause_status', {
    p_show_id: showId,
    p_network: args.network,
  });
  const row = (Array.isArray(status.data) ? status.data[0] : undefined) as
    { paused: boolean; retry_after_seconds: number; lifts_left: number } | undefined;
  if (status.error || !row) {
    args.logError('Passcode pause status failed', status.error);
    return UNAVAILABLE;
  }

  const brake = await args.serviceRpc('passcode_brake_status', {
    p_show_id: showId,
    p_network: args.network,
  });
  const brakeRow = (Array.isArray(brake.data) ? brake.data[0] : undefined) as
    { brake_on: boolean; retry_after_seconds: number; can_open: boolean } | undefined;
  if (brake.error || !brakeRow) {
    args.logError('Passcode brake status failed', brake.error);
    return UNAVAILABLE;
  }

  return {
    status: 200,
    body: {
      paused: row.paused,
      retryAfterSeconds: row.retry_after_seconds,
      liftsLeft: row.lifts_left,
      brakeOn: brakeRow.brake_on === true,
      brakeCanOpen: brakeRow.can_open === true,
      ...(result ? { result } : {}),
    },
  };
}
