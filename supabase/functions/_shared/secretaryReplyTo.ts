// MYK9-2802 (owner decision 2026-12-05): a reply to any exhibitor email goes to the show's
// secretary, not to notifications@. Who that is: `resolveSecretaryEmail` (./resolveSecretaryEmail.ts). This is the one place that rule lives; every exhibitor-facing
// sender spreads `secretaryReplyTo(show.secretary_email)` into its Resend payload.
//
// The address is read on the server by each sender, never anything the client supplied. With none on file (or one that is not a plain single address) the
// payload carries no reply-to at all: no guess at a club or admin address, and a malformed value
// never makes Resend refuse the whole send.

export const PLAIN_ADDRESS = /^[^\s@,;<>"()[\]\\]+@[^\s@,;<>"()[\]\\]+\.[^\s@,;<>"()[\]\\]+$/;

export function secretaryReplyTo(
  secretaryEmail: string | null | undefined
): { reply_to: string } | Record<string, never> {
  const address = secretaryEmail?.trim();
  return address && PLAIN_ADDRESS.test(address) ? { reply_to: address } : {};
}
