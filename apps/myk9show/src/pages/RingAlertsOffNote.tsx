import { useSyncExternalStore } from 'react';
import { BellOff } from 'lucide-react';
import {
  readRingAlertsOff,
  ringAlertsAreOffText,
  subscribeRingAlertsOff,
} from '@/services/notifications/ringAlertsOffNotice';

/** MYK9-3817: the sign-in expired or was ended while ring alerts were on. */
export function RingAlertsOffNote() {
  const state = useSyncExternalStore(subscribeRingAlertsOff, readRingAlertsOff);
  if (state !== 'ended') return null;
  return (
    <p
      role="status"
      className="mb-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-foreground"
    >
      <BellOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {ringAlertsAreOffText()}
    </p>
  );
}
