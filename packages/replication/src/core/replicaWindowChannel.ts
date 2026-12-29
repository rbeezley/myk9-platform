/**
 * Every window of the app (an installed app, each browser tab) shares one
 * IndexedDB replica, but a table's listeners live in one window. A window whose
 * download finds a row another window already saved changes nothing and so
 * notifies no one. The writer therefore announces the change to the others.
 *
 * A channel stays open only while the table has a subscriber: an open one
 * keeps its table reachable for as long as the window lives.
 *
 * Where BroadcastChannel is missing, a window hears only its own writes.
 */
import { DB_NAME } from '../constants';

export interface ReplicaWindowChannel {
  /** Tell the other windows that this table's stored rows changed. */
  announce: () => void;
  /** Start hearing the other windows. Safe to call again while listening. */
  listen: () => void;
  stop: () => void;
}

export function createReplicaWindowChannel(
  tableName: string,
  onOtherWindowChange: () => void
): ReplicaWindowChannel {
  if (typeof BroadcastChannel === 'undefined') {
    return { announce: () => {}, listen: () => {}, stop: () => {} };
  }
  const name = `${DB_NAME}:${tableName}`;
  let listening: BroadcastChannel | null = null;
  return {
    announce: () => {
      const sender = listening ?? new BroadcastChannel(name);
      sender.postMessage(null);
      if (sender !== listening) sender.close();
    },
    listen: () => {
      if (listening) return;
      listening = new BroadcastChannel(name);
      listening.onmessage = () => onOtherWindowChange();
      // Node (tests, scripts) would otherwise stay alive for an open channel.
      (listening as { unref?: () => void }).unref?.();
    },
    stop: () => {
      listening?.close();
      listening = null;
    },
  };
}
