import type { BrowserContext } from '@playwright/test';
import { isLoopbackOrigin } from '../../productionFixtureGuard';

/**
 * The clips create a show, accept entries, record a cash payment and save scores. The SQL side
 * refuses a database that is not this machine (clipDb.ts); this is the matching refusal for the
 * app the browser signs in to, so the SQL staging and the browser's writes can never land on two
 * different databases (MYK9-2935). The app declares which Supabase it was built for in its
 * `myk9-supabase-origin` meta tag, the same marker the load harness checks.
 */

const MARKER = /<meta\s+name="myk9-supabase-origin"\s+content="([^"]*)"/;

/**
 * Throws unless the app is served from this machine and was built for `expectedSupabaseUrl`
 * (the isolated stack's API URL). A missing or different marker is refused.
 */
export async function assertAppUsesStack(
  baseUrl: string,
  expectedSupabaseUrl: string | undefined
): Promise<void> {
  if (!expectedSupabaseUrl || !isLoopbackOrigin(expectedSupabaseUrl)) {
    throw new Error(
      'Set VITE_SUPABASE_URL to the isolated stack API URL (this machine): the clips write rows.'
    );
  }
  if (!isLoopbackOrigin(baseUrl)) {
    throw new Error(`Refusing ${baseUrl}: the app must be served from this machine`);
  }
  const html = await (await fetch(baseUrl)).text();
  const declared = MARKER.exec(html)?.[1];
  if (!declared) {
    throw new Error(
      `Refusing ${baseUrl}: the app does not declare which Supabase it was built for`
    );
  }
  if (new URL(declared).origin !== new URL(expectedSupabaseUrl).origin) {
    throw new Error(
      `Refusing ${baseUrl}: it was built for ${declared}, not the approved stack ${expectedSupabaseUrl}. Rebuild it with VITE_SUPABASE_URL from pnpm qa:isolated-e2e:prepare.`
    );
  }
}

/** A decoded Supabase access token's session id, or undefined when the state holds none. */
export function sessionIdFromStorageState(state: {
  origins: { localStorage: { name: string; value: string }[] }[];
}): string | undefined {
  for (const origin of state.origins) {
    for (const { name, value } of origin.localStorage) {
      if (!/^sb-.*-auth-token$/.test(name)) continue;
      try {
        const token = (JSON.parse(value) as { access_token?: string }).access_token;
        const payload = token?.split('.')[1];
        if (!payload) continue;
        const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
          session_id?: string;
        };
        if (claims.session_id && /^[0-9a-f-]{36}$/.test(claims.session_id))
          return claims.session_id;
      } catch {
        // not a token: try the next entry
      }
    }
  }
  return undefined;
}

/**
 * Proves the SQL connection and the browser's app are one stack: the session the app just signed
 * in on must be a row in the database the clips stage on. Run after sign-in, before any staging.
 */
export function assertSessionIsInDb(
  state: Parameters<typeof sessionIdFromStorageState>[0],
  db: { scalar(sql: string): string }
): void {
  const sessionId = sessionIdFromStorageState(state);
  if (!sessionId)
    throw new Error('Refusing: the sign-in left no session to match against the database');
  if (db.scalar(`SELECT count(*) FROM auth.sessions WHERE id = '${sessionId}'`) !== '1') {
    throw new Error(
      'Refusing: the app signed in on a different database than SUPABASE_DB_URL. Point both at the same isolated stack.'
    );
  }
}

/**
 * Aborts any request to a hosted Supabase project (`*.supabase.co`) and remembers it, so a
 * build pointed at a real backend is caught on the sign-in page, before a password is typed.
 */
export function blockHostedBackend(ctx: BrowserContext): { assertNone(): void } {
  const hosts = new Set<string>();
  void ctx.route(/^https:\/\/[^/]+\.supabase\.(co|in)\//, route => {
    hosts.add(new URL(route.request().url()).hostname);
    return route.abort();
  });
  return {
    assertNone() {
      if (hosts.size) {
        throw new Error(
          `Refusing: the app reached for a hosted backend (${[...hosts].join(', ')}), not this machine's stack`
        );
      }
    },
  };
}
