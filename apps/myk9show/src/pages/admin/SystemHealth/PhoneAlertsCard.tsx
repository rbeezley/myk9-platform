// Phone alerts card on /admin/health (MYK9-2402, plan step 4).
//
// INTENT: Site Admin, "The platform is healthy" (docs/INTENT.md). Urgent alerts page every
// site admin's devices; this card is how an admin proves, before a show weekend, that a
// page really reaches them. "Last confirmed on a device" comes ONLY from opening the test
// alert's link (?confirmTest=<id>), never from the send count: a push service accepting
// the message proves nothing about the phone. Do not replace it with the send result.

import { Link } from 'react-router-dom';
import { BellRing, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCheckedAgo } from '@/features/admin-system-health/systemHealthSelectors';
import { testPageMessage } from '@/features/admin-system-health/operatorPageSelectors';
import {
  useAlertDeviceCount,
  useLastPageConfirmation,
  useSendTestPage,
  type TestConfirmationState,
} from '@/features/admin-system-health/useOperatorPageTest';
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';

function LastConfirmed({ now }: { now: number }) {
  const { data, isLoading, error } = useLastPageConfirmation();
  if (isLoading) return <p className="mt-2 text-sm text-muted-foreground">Checking…</p>;
  if (error) {
    return (
      <p className="mt-2 text-sm text-warning">Could not read when a device last confirmed.</p>
    );
  }
  return (
    <p data-testid="page-last-confirmed" className="mt-2 text-sm text-foreground">
      {data
        ? `Last confirmed on a device: ${new Date(data).toLocaleString('en-US', {
            timeZone: 'America/New_York',
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })} (${formatCheckedAgo(data, now)})`
        : 'Last confirmed on a device: never'}
    </p>
  );
}

/** MYK9-3816: shown without anyone pressing the test button. */
function NoDeviceWarning() {
  const { data, error } = useAlertDeviceCount();
  if (error) {
    return (
      <p className="mt-2 text-sm text-warning">Could not check whether a device gets alerts.</p>
    );
  }
  if (data !== 0) return null;
  return (
    <p role="alert" className="mt-2 text-sm font-medium text-warning">
      No site admin has a device set up. Urgent alerts will come by email only.{' '}
      <Link to="/account?section=notifications" className="underline">
        Turn on alerts
      </Link>
    </p>
  );
}

/**
 * `confirmation` comes from the page (useConfirmTestFromLink), not from this card, so it
 * survives the board moving between its loading, error and loaded layouts. `now` is the
 * board's ticking clock.
 */
export function PhoneAlertsCard({
  now,
  confirmation,
}: {
  now: number;
  confirmation: TestConfirmationState;
}) {
  const send = useSendTestPage();

  const result = send.data;
  const outcomeText = send.error ? 'Sending failed' : result ? testPageMessage(result) : null;
  const outcomeTone =
    send.error || result?.outcome === 'failed'
      ? 'text-destructive'
      : result?.outcome === 'no_device'
        ? 'text-warning'
        : 'text-success';

  return (
    <BoardCard>
      <Eyebrow>Phone alerts</Eyebrow>
      <p className="mt-2 text-sm text-muted-foreground">
        Urgent alerts go to every site admin&apos;s devices. Send a test, then open it on your
        phone.
      </p>

      {confirmation === 'confirmed' && (
        <p role="status" className="mt-2 text-sm font-medium text-success">
          Confirmed: this device gets alerts.
        </p>
      )}
      {confirmation === 'refused' && (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          This test alert could not be confirmed. Send a new one.
        </p>
      )}

      <NoDeviceWarning />

      <LastConfirmed now={now} />

      <Button
        variant="outline"
        className="mt-3 w-full"
        onClick={() => send.mutate()}
        disabled={send.isPending}
      >
        {send.isPending ? (
          <LoaderCircle aria-hidden className="size-4 animate-spin" />
        ) : (
          <BellRing aria-hidden className="size-4" />
        )}
        Send a test alert to my phone
      </Button>

      {outcomeText && (
        <p role="status" data-testid="page-test-outcome" className={`mt-2 text-sm ${outcomeTone}`}>
          {outcomeText}
          {result?.outcome === 'no_device' && !send.error && (
            <>
              {' '}
              <Link to="/account?section=notifications" className="font-medium underline">
                Open Account
              </Link>
            </>
          )}
        </p>
      )}
    </BoardCard>
  );
}
