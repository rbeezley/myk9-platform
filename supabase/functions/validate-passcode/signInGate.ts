export interface SignInAttempt {
  outcome: 'ok' | 'invalid' | 'blocked';
  show_id: string | null;
  role: 'admin' | 'judge' | 'steward' | 'exhibitor' | null;
  passcode_generation: string | null;
  person_id: string | null;
  blocked_scope: 'device' | 'network' | 'platform' | null;
  retry_after_seconds: number;
  remaining_attempts: number;
}

export interface OperatorAlertInsert {
  source: string;
  severity: 'error';
  title: string;
  detail: Record<string, unknown>;
  dedupe_key: string;
}

export type SignInGateResult =
  | { kind: 'attempt'; attempt: SignInAttempt }
  | { kind: 'response'; status: 429 | 503; body: Record<string, unknown> };

export interface SignInGateArgs {
  network: string;
  /** The first letter of the code tried, lowercased; names the brake in an alert. */
  letter: string;
  attempt: () => Promise<{ data: unknown; error: unknown }>;
  persistAlert: (alert: OperatorAlertInsert) => Promise<void>;
  logError: (message: string, error?: unknown) => void;
  now?: () => Date;
}

const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A device id is only ever a counter key; anything else is treated as absent. */
export function parseDeviceId(value: unknown): string | null {
  return typeof value === 'string' && DEVICE_ID.test(value) ? value.toLowerCase() : null;
}

function describeWait(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 90) return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  return hoursAndMinutes(minutes);
}

function hoursAndMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const whole = hours === 1 ? '1 hour' : `${hours} hours`;
  if (minutes === 0) return whole;
  return `${whole} ${minutes === 1 ? '1 minute' : `${minutes} minutes`}`;
}

export type BlockedScope = 'device' | 'network' | 'platform';

export function blockedMessage(scope: BlockedScope, seconds: number): string {
  if (scope === 'platform') {
    // MYK9-3917: waiting is rarely the answer here, so lead with what works now.
    return 'Sign-in with this code is paused on new connections. Join the Wi-Fi the show staff use, or ask the show secretary to allow sign-ins.';
  }
  const wait = describeWait(seconds);
  return scope === 'device'
    ? `Too many wrong codes on this device. Try again in ${wait}.`
    : `Sign-in is paused on this network. Try again in ${wait}, use mobile data, or ask the show secretary.`;
}

function blockedScope(value: SignInAttempt['blocked_scope']): BlockedScope {
  return value === 'device' || value === 'platform' ? value : 'network';
}

function isSignInAttempt(value: unknown): value is SignInAttempt {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<SignInAttempt>;
  return (
    (row.outcome === 'ok' || row.outcome === 'invalid' || row.outcome === 'blocked') &&
    Number.isInteger(row.retry_after_seconds) &&
    Number.isInteger(row.remaining_attempts)
  );
}

async function alertOnce(args: SignInGateArgs, alert: OperatorAlertInsert): Promise<void> {
  try {
    await args.persistAlert(alert);
  } catch (error) {
    args.logError('Failed to persist passcode sign-in alert', error);
  }
}

/** Runs the one database call that limits, checks and records a sign-in. Fails closed. */
export async function attemptSignIn(args: SignInGateArgs): Promise<SignInGateResult> {
  let result: { data: unknown; error: unknown };
  try {
    result = await args.attempt();
  } catch (error) {
    result = { data: null, error };
  }

  const row = Array.isArray(result.data) ? result.data[0] : undefined;

  if (result.error || !isSignInAttempt(row)) {
    args.logError('Passcode sign-in check unavailable', result.error);
    await alertOnce(args, {
      source: 'validate-passcode',
      severity: 'error',
      title: 'Passcode sign-in check unavailable',
      detail: { component: 'attempt_passcode_sign_in', network: args.network },
      dedupe_key: `attempt_passcode_sign_in:${args.network}`,
    });
    return {
      kind: 'response',
      status: 503,
      body: {
        error: 'rate_limit_unavailable',
        message: 'Passcode validation is temporarily unavailable. Please try again.',
      },
    };
  }

  if (row.outcome !== 'blocked') return { kind: 'attempt', attempt: row };

  const scope = blockedScope(row.blocked_scope);
  const day = (args.now?.() ?? new Date()).toISOString().slice(0, 10);
  if (scope === 'platform') {
    // One open alert per code letter per day: many networks are entering wrong codes.
    await alertOnce(args, {
      source: 'validate-passcode',
      severity: 'error',
      title: 'Passcode sign-in brake is on',
      detail: { letter: args.letter, retry_after_seconds: row.retry_after_seconds },
      dedupe_key: `passcode_brake:${args.letter}:${day}`,
    });
  } else if (scope === 'network') {
    // One open alert per network per day. Resolving it lets a pause that goes on alert again.
    await alertOnce(args, {
      source: 'validate-passcode',
      severity: 'error',
      title: 'Passcode sign-in paused for a network',
      detail: { network: args.network, retry_after_seconds: row.retry_after_seconds },
      dedupe_key: `passcode_network_paused:${args.network}:${day}`,
    });
  }

  return {
    kind: 'response',
    status: 429,
    body: {
      error: 'rate_limited',
      message: blockedMessage(scope, row.retry_after_seconds),
      retry_after_seconds: row.retry_after_seconds,
      remaining_attempts: 0,
    },
  };
}
