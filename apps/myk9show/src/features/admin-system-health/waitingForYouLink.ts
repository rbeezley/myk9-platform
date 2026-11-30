/**
 * The "Waiting for you" block at the top of /admin/payouts (MYK9-2538): its
 * element id and the link to it. A leaf module, so the dashboard's pure
 * selectors and System health can link to the block without importing the
 * Payouts page component and everything it renders.
 */
export const WAITING_FOR_YOU_ID = 'waiting-for-you';
export const WAITING_FOR_YOU_HREF = `/admin/payouts#${WAITING_FOR_YOU_ID}`;
