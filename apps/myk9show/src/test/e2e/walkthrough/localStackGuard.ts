import type { BrowserContext } from '@playwright/test';
import { PRODUCTION_PROJECT_REF, isLoopbackOrigin } from '../../productionFixtureGuard';

/**
 * The clips create a show, accept entries, record a cash payment and save scores. The SQL side
 * refuses a database that is not this machine (clipDb.ts); this is the same refusal for the
 * app the browser signs in to, because a preview built for production would otherwise take
 * every one of those writes (MYK9-2935).
 */

const SCRIPT_SRC = /<(?:script|link)\b[^>]*?(?:src|href)="([^"]+\.js)"/g;

/**
 * Throws unless the app is served from this machine and the scripts it loads do not name the
 * production project. Build it with the isolated stack's VITE_SUPABASE_URL (the README says how).
 */
export async function assertAppUsesLocalStack(baseUrl: string): Promise<void> {
  if (!isLoopbackOrigin(baseUrl)) {
    throw new Error(
      `Refusing ${baseUrl}: the clips write rows, so the app must be served from this machine`
    );
  }
  const index = await (await fetch(baseUrl)).text();
  const scripts = [...index.matchAll(SCRIPT_SRC)].map(m => new URL(m[1]!, baseUrl).href);
  // The page itself is not read: its CSP names the production project on every build.
  for (const url of scripts) {
    const text = await (await fetch(url)).text();
    if (text.includes(PRODUCTION_PROJECT_REF)) {
      throw new Error(
        `Refusing ${baseUrl}: ${url} names the production project. Rebuild the app against the isolated stack (VITE_SUPABASE_URL from pnpm qa:isolated-e2e:prepare).`
      );
    }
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
