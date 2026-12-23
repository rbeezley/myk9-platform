import { useCallback, useEffect, useState } from 'react';
import { PauseCircle } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { notifications } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';

const RECHECK_MS = 60_000;
const LIFT_FAILED = "Couldn't allow sign-ins. Check your connection and try again.";

interface PauseStatus {
  paused: boolean;
  /** One device, or everyone on a network. */
  scope: 'network' | 'device' | null;
  retryAfterSeconds: number;
  liftsLeft: number;
  result?: string;
}

async function callPause(action: 'pause-status' | 'lift-pause', showId: string) {
  const { data, error } = await supabase.functions.invoke('validate-passcode', {
    body: { action, showId },
  });
  if (error || typeof data?.paused !== 'boolean') return null;
  return data as PauseStatus;
}

function waitText(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes >= 90) return `about ${Math.ceil(minutes / 60)} hours`;
  return minutes === 1 ? 'about 1 minute' : `about ${minutes} minutes`;
}

/**
 * Tells a show's secretary that access-code sign-in is paused after too many wrong codes, and lets
 * them lift it (MYK9-3439). Online only; shows nothing when not paused or when it cannot check.
 */
export function SignInPauseNotice({ showId }: { showId: string }) {
  const [status, setStatus] = useState<PauseStatus | null>(null);
  const [lifting, setLifting] = useState(false);

  const check = useCallback(async () => {
    try {
      setStatus(await callPause('pause-status', showId));
    } catch {
      setStatus(null);
    }
  }, [showId]);

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [check]);

  async function lift() {
    setLifting(true);
    try {
      const next = await callPause('lift-pause', showId);
      if (!next) {
        notifications.error(LIFT_FAILED);
        return;
      }
      setStatus(next);
      if (next.result === 'lifted' && next.paused) {
        notifications.info(
          'Some sign-ins are allowed again. The rest end their wait on their own.'
        );
      } else if (next.result === 'lifted') {
        notifications.success(
          'Sign-ins are allowed again. If a phone is still paused, join the venue Wi-Fi and open Access codes again.'
        );
      }
    } catch {
      notifications.error(LIFT_FAILED);
    } finally {
      setLifting(false);
    }
  }

  if (!status?.paused) return null;
  const oneDevice = status.scope === 'device';
  const wait = waitText(status.retryAfterSeconds);

  return (
    <Alert className="mb-3">
      <PauseCircle className="h-4 w-4" />
      <AlertTitle>
        {oneDevice ? 'A device is paused from signing in' : 'Access code sign-in is paused'}
      </AlertTitle>
      <AlertDescription className="space-y-2">
        <p>
          {oneDevice
            ? `Too many wrong codes were entered on it. It can try again in ${wait}. Others can still sign in.`
            : `Too many wrong codes were entered. Sign-in opens again in ${wait}. People already signed in are not affected.`}
        </p>
        {status.liftsLeft > 0 ? (
          <Button size="touch" onClick={lift} disabled={lifting}>
            {lifting ? 'Allowing…' : 'Allow sign-ins again'}
          </Button>
        ) : (
          <p>This pause can't be lifted again today. It ends on its own.</p>
        )}
      </AlertDescription>
    </Alert>
  );
}
