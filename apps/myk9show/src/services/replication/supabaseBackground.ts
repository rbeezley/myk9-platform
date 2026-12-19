import { supabase as client } from '@/services/database/supabaseClient';
import { PRIORITY_HEADER } from '@/services/database/requestScheduler/requestClass';

/**
 * MYK9-3224: the Supabase client for modules that only run replication passes, scans and proofs.
 * Every query built through it carries the `background` scheduler class, so it queues behind
 * whatever the open screen needs. Opt in per module, only for reads no user is waiting on: an
 * untagged read is a screen read, which is the safe way to be wrong (a missed tag costs a little
 * fairness, a wrong tag can hold a person's own screen behind a sync). Reads that serve a page, a
 * dialog or a write stay on the plain client. Only reads are classed: a write, a non-read RPC and
 * `/auth/v1` stay critical whatever header they carry, and the header never leaves the browser.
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
