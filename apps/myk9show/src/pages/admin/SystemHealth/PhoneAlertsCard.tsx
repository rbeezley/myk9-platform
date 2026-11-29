// Phone alerts card on /admin/health (MYK9-2402, plan step 4).
//
// INTENT: Site Admin, "The platform is healthy" (docs/INTENT.md). Urgent alerts page every
// site admin's devices; this card is how an admin proves, before a show weekend, that a
// page really reaches them. "Last confirmed on a device" comes ONLY from opening the test
// alert's link (?confirmTest=<id>), never from the send count: a push service accepting
// the message proves nothing about the phone. Do not replace it with the send result.

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useListUrlParams } from '@/hooks/useListUrlParams';
import { formatCheckedAgo } from '@/features/admin-system-health/systemHealthSelectors';
import { testPageMessage } from '@/features/admin-system-health/operatorPageSelectors';
import {
  useConfirmTestPage,
  useLastPageConfirmation,
  useSendTestPage,
} from '@/features/admin-system-health/useOperatorPageTest';
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';

/** Records the confirmation once when the page opens from a test alert's link. */
function useConfirmFromLink() {
  const { searchParams, patch } = useListUrlParams();
  const testId = searchParams.get('confirmTest');
  const confirm = useConfirmTestPage();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!testId || handled.current === testId) return;
    handled.current = testId;
    confirm.mutate(testId);
    patch({ confirmTest: null });
  }, [testId, confirm, patch]);

  return confirm;
}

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

export function PhoneAlertsCard() {
  const confirm = useConfirmFromLink();
  const send = useSendTestPage();
  const [now] = useState(() => Date.now());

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

      {confirm.isSuccess && (
        <p role="status" className="mt-2 text-sm font-medium text-success">
          Confirmed: this device gets alerts.
        </p>
      )}
      {confirm.isError && (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          This test alert could not be confirmed. Send a new one.
        </p>
      )}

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
