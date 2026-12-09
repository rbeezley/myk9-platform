import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ShieldAlert, X } from 'lucide-react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useOnlineStatus } from '@/lib/networkUtils';
import { OFFLINE_SAVED_MESSAGE } from '@/lib/offlineCopy';
import { OFFLINE_TOAST_ID } from './networkStatusToast';

/**
 * Visible marker that role/permission data is being served from the
 * device-local cache because the network fetch failed on a cold boot
 * (MYK9-200). Renders nothing while permissions are live. Offset above
 * NetworkStatusIndicator's slot so the two notices stack instead of overlap.
 */
export const RbacOfflineNotice: React.FC = () => {
  const { rbacFromCacheAt, rbacAccessExpiredAt } = useAuthContext();
  const isOnline = useOnlineStatus();
  // Ephemeral, keyed on the saved-permissions timestamp: a new offline boot brings the card back.
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  // MYK9-2667: saved staff access ended at its earliest grant expiry. This state has no
  // saved-permissions timestamp (a cold boot from an expired copy), so it keys on its own.
  const noticeKey = rbacAccessExpiredAt ?? rbacFromCacheAt;
  const showsOfflineSentence = Boolean(noticeKey) && !isOnline;

  // One offline message, not two (MYK9-2014): this card carries the "saved on this
  // device" sentence, so the offline toast is dropped. The provider's own effect runs
  // after this one on a shared mount, hence the deferred dismiss.
  useEffect(() => {
    if (!showsOfflineSentence) return;
    const timer = setTimeout(() => toast.dismiss(OFFLINE_TOAST_ID), 0);
    return () => clearTimeout(timer);
  }, [showsOfflineSentence]);

  if (!noticeKey || hiddenFor === noticeKey) return null;

  const asOf = new Date(noticeKey).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div className="pointer-events-none fixed bottom-24 left-4 right-4 z-50 md:left-auto md:right-4 [html.has-docked-panel_&]:md:right-[calc(var(--docked-panel-width)+1rem)] md:max-w-sm">
      <Alert className="pointer-events-none relative border-orange-200 bg-orange-50 pr-12">
        <ShieldAlert className="h-4 w-4 text-orange-600" />
        <AlertDescription>
          <div className="font-medium text-orange-800">
            {rbacAccessExpiredAt && isOnline ? 'Staff access ended' : 'Working offline'}
          </div>
          {rbacAccessExpiredAt ? (
            <div className="text-sm text-orange-800">
              The staff access saved on this device ended at {asOf}.{' '}
              {isOnline
                ? 'It will be checked again shortly.'
                : 'It will be checked again when the device is back online.'}
            </div>
          ) : (
            <div className="text-sm text-orange-800">
              Using your saved permissions as of {asOf}. They will refresh automatically when the
              connection returns.
            </div>
          )}
          {showsOfflineSentence && (
            <div className="text-sm text-orange-800">{OFFLINE_SAVED_MESSAGE}</div>
          )}
        </AlertDescription>
        {/* After the message, so a screen reader reads the notice before the button. Hiding is the
            person's choice: show pages keep their header offline line, and the toast stays
            dismissed (MYK9-2014), so no second floating card replaces this one. */}
        <button
          type="button"
          aria-label="Hide this notice"
          onClick={() => setHiddenFor(noticeKey)}
          className="pointer-events-auto absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-md text-orange-800 hover:bg-orange-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </Alert>
    </div>
  );
};
