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
  /** MYK9-3917: this device's connection can be opened now. */
  brakeCanOpen?: boolean;
  result?: string;
}

type PauseAction = 'pause-status' | 'lift-pause' | 'open-connection';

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
 * them lift it (MYK9-3439). Separately, while the site-wide brake refuses codes on this device's
 * connection, lets them open that connection (MYK9-3917). Online only; shows nothing when neither
 * applies or when it cannot check.
 */
export function SignInPauseNotice({ showId }: { showId: string }) {
  const [status, setStatus] = useState<PauseStatus | null>(null);
  const [lifting, setLifting] = useState(false);
  const [opening, setOpening] = useState(false);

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
      if (next.result === 'lifted' && next.brakeOn) {
        notifications.info(
          'The pause for wrong codes on these connections is lifted. Some codes are still paused here by the site-wide pause above.'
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

  async function open() {
    setOpening(true);
    try {
      const next = await callPause('open-connection', showId);
      if (!next) {
        notifications.error(LIFT_FAILED);
        return;
      }
      setStatus(next);
      if (next.result === 'opened') {
        notifications.success(
          'Sign-ins are allowed on this connection. Have people join the same Wi-Fi.'
        );
      } else if (next.result === 'opened_paused') {
        notifications.info(
          'This connection is allowed, but it is still paused for too many wrong codes on it.'
        );
      } else if (next.result === 'limit_reached') {
        notifications.error("This connection can't be allowed right now.");
      }
    } catch {
      notifications.error(LIFT_FAILED);
    } finally {
      setOpening(false);
    }
  }

  const brake = status?.brakeOn ? (
    <Alert className="mb-3">
      <PauseCircle className="h-4 w-4" />
      <AlertTitle>Some access codes are paused on new connections</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>
          Many wrong codes were entered across myK9, so some access codes now work only on
          connections your show staff have already used. People already signed in are not affected,
          and other codes work as usual.
        </p>
        {status.brakeCanOpen ? (
          <>
            <p>
              Allow sign-ins on the connection this device is using, then have people join the same
              Wi-Fi. This uses one of the show's daily lifts.
            </p>
            <Button size="touch" onClick={open} disabled={opening}>
              {opening ? 'Allowing…' : 'Allow sign-ins on this connection'}
            </Button>
          </>
        ) : (
          <p>
            Sign-ins can't be allowed from this connection right now. Have people join the Wi-Fi
            your show staff use; the pause ends on its own.
          </p>
        )}
      </AlertDescription>
    </Alert>
  ) : null;

  if (!status?.paused) return brake;

  return (
    <>
      {brake}
      <Alert className="mb-3">
        <PauseCircle className="h-4 w-4" />
        <AlertTitle>Access code sign-in is paused for some connections</AlertTitle>
        <AlertDescription className="space-y-2">
          <p>
            Too many wrong codes were entered. Phones on an affected Wi-Fi or mobile connection can
            sign in again within {waitText(status.retryAfterSeconds)}. Other connections still work,
            and people already signed in are not affected.
          </p>
          {status.brakeOn ? (
            <p>Lifting this pause does not lift the site-wide pause above.</p>
          ) : null}
          {status.liftsLeft > 0 ? (
            <Button size="touch" onClick={lift} disabled={lifting}>
              {lifting ? 'Allowing…' : 'Allow sign-ins again'}
            </Button>
          ) : (
            <p>No lifts are available right now. The pause ends on its own.</p>
          )}
        </AlertDescription>
      </Alert>
    </>
  );
}
