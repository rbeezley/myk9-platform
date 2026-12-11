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
