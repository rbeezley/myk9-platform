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
  retryAfterSeconds: number;
  liftsLeft: number;
  /** MYK9-3917: the site-wide brake refuses codes on this device's connection. */
  brakeOn?: boolean;
  /** MYK9-3917: the site-wide brake is on somewhere, so new connections may be refused. */
  brakeActive?: boolean;
  result?: string;
}

type PauseAction = 'pause-status' | 'lift-pause';

async function callPause(action: PauseAction, showId: string) {
  const { data, error } = await supabase.functions.invoke('validate-passcode', {
    body: { action, showId },
  });
  if (error || typeof data?.paused !== 'boolean') return null;
  return data as PauseStatus;
}

function waitText(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 90) return minutes === 1 ? 'about 1 minute' : `about ${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const whole = hours === 1 ? '1 hour' : `${hours} hours`;
  if (rest === 0) return `about ${whole}`;
  return `about ${whole} ${rest === 1 ? '1 minute' : `${rest} minutes`}`;
}

/**
 * Tells a show's secretary that access-code sign-in is paused after too many wrong codes, and lets
 * them lift it (MYK9-3439). Also says when the site-wide brake refuses some codes on this device's
 * connection (MYK9-3917), which no lift changes. Online only; shows nothing when neither applies or
 * when it cannot check.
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
      if (next.result === 'lifted' && (next.brakeOn || next.brakeActive)) {
        notifications.info(
          'That pause is lifted. Some codes still work only on connections your show staff have already used.'
        );
      } else if (next.result === 'lifted' && next.paused) {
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

  if (!status) return null;

  if (!status.paused && !status.brakeOn) return null;

  return (
    <Alert className="mb-3">
      <PauseCircle className="h-4 w-4" />
      <AlertTitle>
        {status.paused
          ? 'Access code sign-in is paused for some connections'
          : 'Some access codes are paused on new connections'}
      </AlertTitle>
      <AlertDescription className="space-y-2">
        {status.paused && (status.brakeOn || status.brakeActive) ? (
          <p>
            Too many wrong codes were entered on some Wi-Fi or mobile connections. Phones on them
            are paused for {waitText(status.retryAfterSeconds)}. People already signed in are not
            affected.
          </p>
        ) : status.paused ? (
          <p>
            Too many wrong codes were entered. Phones on an affected Wi-Fi or mobile connection can
            sign in again within {waitText(status.retryAfterSeconds)}. Other connections still work,
            and people already signed in are not affected.
          </p>
        ) : null}
        {status.brakeOn || (status.paused && status.brakeActive) ? (
          <p>
            Many wrong codes were entered across myK9, so some access codes work only on connections
            your show staff have already used. Have people try the Wi-Fi your staff use; if that
            does not work either, wait.{' '}
            {status.paused ? '' : 'People already signed in are not affected. '}This ends on its
            own.
          </p>
        ) : null}
        {!status.paused ? null : status.liftsLeft > 0 ? (
          <Button size="touch" onClick={lift} disabled={lifting}>
            {lifting ? 'Allowing…' : 'Allow sign-ins again'}
          </Button>
        ) : (
          <p>No lifts are available right now. The pause ends on its own.</p>
        )}
      </AlertDescription>
    </Alert>
  );
}
