import { supabase } from '@/lib/supabase';
import { toFormMoneyRead, type FormMoneyRead } from './formMoneyRead';

/**
 * MYK9-2710: the Financial Report's money, read online from `financial_report_forms`.
 *
 * Online only, on purpose (owner decision 5): it is one server read that either succeeds or
 * fails, and covers deleted entries, entries with no form yet and every refund, which no
 * device replica holds whole. A failed read throws, so the report prints that money totals
 * need a connection instead of $0.
 */
/** The read refused a form or card-order link it cannot trust (23514): not a connection. */
export class MoneyLinksRefusedError extends Error {}

export async function fetchFinancialReportForms(showId: string): Promise<FormMoneyRead> {
  const { data, error } = await supabase.rpc('financial_report_forms', { p_show_id: showId });
  if (error?.code === '23514') throw new MoneyLinksRefusedError(error.message);
  if (error) throw new Error(error.message);
  return toFormMoneyRead(data);
}
