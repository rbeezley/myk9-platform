// What a webhook does with an event whose Stripe mode is not its key's
// (MYK9-2436). The function holds one key, which reads only its own mode, so
// such an event cannot be re-read from Stripe.
//
// - A live key receiving a TEST event is normal: Stripe sends production
//   Connect endpoints both live and test events
//   (docs.stripe.com/connect/webhooks). This deployment never reads or pays
//   out from test rows, so the event is acknowledged without a write.
// - A test key receiving a LIVE event means the key or the endpoint is
//   misconfigured. The event throws (5xx), so the operator is alerted and
//   Stripe keeps redelivering it until the key is corrected; it is then
//   re-read and applied.
//
// Kept free of Deno and npm imports so vitest can run it.

export type EventModeDisposition = 'same-mode' | 'ignore-test-event';

export function eventModeDisposition(
  keyLivemode: boolean,
  eventLivemode: boolean,
  what: string
): EventModeDisposition {
  if (eventLivemode === keyLivemode) return 'same-mode';
  if (keyLivemode) return 'ignore-test-event';
  throw new Error(
    `${what} is a live-mode event but this function holds a test key: cannot re-read it; Stripe will retry once the key is corrected`
  );
}
