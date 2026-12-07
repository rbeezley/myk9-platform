import {
  fetchShowEmailDeliveryHistory,
  type EmailDeliveryCursor,
  type EmailDeliveryRpcRowPage,
  type EmailDeliverySupabaseClient,
} from './api';

/** The RPC rejects a limit above 100. 100 a page, 100 pages is 10,000, far past any show. The cap only stops a runaway cursor. */
const PAGE_SIZE = 100;
const MAX_PAGES = 100;

/**
 * MYK9-2863: the server pages by cursor only, so the delivery table loads the show's whole
 * history and sorts, filters, searches and pages it in the browser.
 */
export async function fetchAllShowEmailDeliveryHistory(args: {
  supabase: EmailDeliverySupabaseClient;
  showId: string;
}): Promise<EmailDeliveryRpcRowPage['rows']> {
  const rows: EmailDeliveryRpcRowPage['rows'] = [];
  let cursor: EmailDeliveryCursor | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result: EmailDeliveryRpcRowPage = await fetchShowEmailDeliveryHistory({
      ...args,
      limit: PAGE_SIZE,
      cursor,
    });
    rows.push(...result.rows);
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return rows;
}
