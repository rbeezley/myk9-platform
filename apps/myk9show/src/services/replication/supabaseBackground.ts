import { supabase as client } from '@/services/database/supabaseClient';
import { PRIORITY_HEADER } from '@/services/database/requestScheduler/requestClass';

/**
 * MYK9-3224: the Supabase client as replication sees it. Every query built through it carries
 * the `background` scheduler class, so replication passes, count and id scans, class enrichment
 * and proofs queue behind whatever the open screen needs, and a new read added to this folder is
 * tagged without anyone remembering to. The tag is only read for reads: a write, a non-read RPC
 * and `/auth/v1` stay critical whatever header they carry. The header never leaves the browser.
 *
 * Tagging happens on the builder a query method returns, because postgrest-js keeps request
 * headers on the builder. Builders without `setHeader` (test doubles) pass through untouched.
 */
type Builder = { setHeader?: (name: string, value: string) => unknown };

const tag = (value: unknown): unknown => {
  const builder = value as Builder | null;
  return builder && typeof builder === 'object' && typeof builder.setHeader === 'function'
    ? builder.setHeader(PRIORITY_HEADER, 'background')
    : value;
};

const taggingQuery = <Q extends object>(query: Q): Q =>
  new Proxy(query, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) =>
        tag((value as (...a: unknown[]) => unknown).apply(target, args));
    },
  });

export const withBackgroundTag = <C extends object>(base: C): C =>
  new Proxy(base, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown;
      if (prop === 'from') {
        return (...args: unknown[]) =>
          taggingQuery(
            (target as unknown as { from: (...a: unknown[]) => object }).from.apply(target, args)
          );
      }
      if (prop === 'rpc') {
        return (...args: unknown[]) =>
          tag((target as unknown as { rpc: (...a: unknown[]) => unknown }).rpc.apply(target, args));
      }
      return typeof value === 'function'
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    },
  });

export const supabase: typeof client = withBackgroundTag(client);

/**
 * The plain client, for a read a user is waiting on (a row refetch after a rejected save, a screen's
 * on-demand hydrate, a write's pre-read). It queues as a screen read, ahead of replication passes.
 */
export const supabaseScreen: typeof client = client;
