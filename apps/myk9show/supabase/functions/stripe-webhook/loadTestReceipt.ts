// MYK9-3377: the load tests' accounts have no mailbox, and Resend allows 100 emails a day.
// An entry-rush run pays through Stripe's test mode, so its receipts are skipped here.

const LOAD_TEST_ADDRESS =
  /^(load-exhibitor-\d+|load-secretary-\d+|rush-exhibitor-\d{3})@myk9t\.com$/;

/**
 * True only for a TEST-MODE checkout paid by a load-test account. A live payment always gets its
 * receipt, whatever the address says.
 */
export function isLoadTestReceipt(session: { livemode: boolean }, email: string): boolean {
  return session.livemode === false && LOAD_TEST_ADDRESS.test(email.trim().toLowerCase());
}
