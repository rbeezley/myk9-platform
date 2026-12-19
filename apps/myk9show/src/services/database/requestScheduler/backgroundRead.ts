import { PRIORITY_HEADER, type ReadClass } from './requestClass';

interface Taggable {
  setHeader?(name: string, value: string): unknown;
}

/**
 * MYK9-3224: tags one Supabase read with a scheduler class, so replication passes, message
 * threads and heartbeats queue behind the screen the user is looking at. An untagged read counts
 * as a screen read, so a missed tag fails safe. The header never leaves the browser (the
 * scheduler strips it), and a write cannot be downgraded by it. Builders without `setHeader`
 * (test doubles) pass through untouched.
 */
export function tagRead<Q>(query: Q, cls: ReadClass): Q {
  const builder = query as Taggable;
  if (typeof builder.setHeader !== 'function') return query;
  return builder.setHeader(PRIORITY_HEADER, cls) as Q;
}

/** A replication, message or prefetch read: waits behind anything the open screen needs. */
export const asBackgroundRead = <Q>(query: Q): Q => tagRead(query, 'background');

/** A heartbeat or tracking ping: the first thing dropped under pressure. */
export const asTelemetryRead = <Q>(query: Q): Q => tagRead(query, 'telemetry');
