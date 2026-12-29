/**
 * Every window of the app (an installed app, each browser tab) shares one
 * IndexedDB replica, but a table's listeners live in one window. A window whose
 * download finds a row another window already saved changes nothing and so
 * notifies no one. The writer therefore announces the change to the others.
 *
 * Where BroadcastChannel is missing, a window hears only its own writes.
 */
import { DB_NAME } from '../constants';

export interface ReplicaWindowChannel {
  /** Tell the other windows that this table's stored rows changed. */
  announce: () => void;
}

export function openReplicaWindowChannel(
  tableName: string,
  onOtherWindowChange: () => void
): ReplicaWindowChannel {
  if (typeof BroadcastChannel === 'undefined') return { announce: () => {} };
  const channel = new BroadcastChannel(`${DB_NAME}:${tableName}`);
  channel.onmessage = () => onOtherWindowChange();
  // Node (tests, scripts) would otherwise stay alive for an open channel.
  (channel as { unref?: () => void }).unref?.();
  return { announce: () => channel.postMessage(null) };
}
