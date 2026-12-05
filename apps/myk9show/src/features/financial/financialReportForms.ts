import { supabase } from '@/lib/supabase';
import { toFormMoneyRow, type FinancialReportFormRowRaw, type FormMoneyRow } from './formMoney';

/**
 * MYK9-2710: the Financial Report's money, read online from `financial_report_forms`.
 *
 * Online only, on purpose (owner decision 5): it is one server read that either succeeds or
 * fails, and covers deleted entries, entries with no form yet and every refund, which no
 * device replica holds whole. A failed read throws, so the report prints that money totals
 * need a connection instead of $0.
 */
export async function fetchFinancialReportForms(showId: string): Promise<FormMoneyRow[]> {
  const { data, error } = await supabase.rpc('financial_report_forms', { p_show_id: showId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as FinancialReportFormRowRaw[]).map(toFormMoneyRow);
}
