/**
 * The /admin/health test alert (MYK9-2402, plan step 4). Online-only admin calls, like the
 * rest of this board: the send goes to the page-operator edge function, the confirmation
 * is the confirm_operator_page_test RPC, and "Last confirmed on a device" reads the
 * caller's own operator_page_tests rows (RLS: own rows, site admins only).
 *
 * The confirmation is the only source of "Last confirmed": a push service accepting the
 * test proves nothing about the phone, so the send count never stands in for it.
 */
import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useListUrlParams } from '@/hooks/useListUrlParams';
import { supabase } from '@/services/database/supabaseClient';
import type { TestPageResult } from './operatorPageSelectors';

export const LAST_PAGE_CONFIRMATION_QUERY_KEY = [
  'admin',
  'system-health',
  'operator-page-confirmation',
] as const;

// operator_page_tests and confirm_operator_page_test are newer than the checked-in
// generated types (migration 20261129051700), so the client is narrowed structurally
// here. One cast, in one place; drop it once the types regenerate after the push.
const pageTestDb = supabase as unknown as {
  from(table: 'operator_page_tests'): {
    select(columns: 'confirmed_at'): {
      not(
        column: 'confirmed_at',
        operator: 'is',
        value: null
      ): {
        order(
          column: 'confirmed_at',
          options: { ascending: boolean }
        ): {
          limit(count: number): PromiseLike<{
            data: Array<{ confirmed_at: string | null }> | null;
            error: unknown;
          }>;
        };
      };
    };
  };
  rpc(
    fn: 'confirm_operator_page_test',
    args: { p_test_id: string }
  ): PromiseLike<{ data: unknown; error: unknown }>;
};

async function fetchLastConfirmation(): Promise<string | null> {
  const { data, error } = await pageTestDb
    .from('operator_page_tests')
    .select('confirmed_at')
    .not('confirmed_at', 'is', null)
    .order('confirmed_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return data?.[0]?.confirmed_at ?? null;
}

/** When the caller last opened a test alert on a device, or null when never. */
export function useLastPageConfirmation() {
  return useQuery({
    queryKey: LAST_PAGE_CONFIRMATION_QUERY_KEY,
    queryFn: fetchLastConfirmation,
    staleTime: 30_000,
    // Polls like the other health queries, so a board open on a desktop picks up the
    // confirmation made by opening the test alert on a phone.
    refetchInterval: 60_000,
  });
}

function readTestResult(data: unknown): TestPageResult {
  const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const outcome = record.outcome;
  const sent = typeof record.sent === 'number' ? record.sent : 0;
  const devices = typeof record.devices === 'number' ? record.devices : 0;
  if (outcome === 'sent' || outcome === 'no_device' || outcome === 'failed') {
    return { outcome, sent, devices };
  }
  // An answer this page cannot read is not a success.
  return { outcome: 'failed', sent: 0, devices };
}

/** Send a test alert to every device the caller has turned alerts on for. */
export function useSendTestPage() {
  return useMutation<TestPageResult, Error, void>({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('page-operator', {
        body: { mode: 'test' },
      });
      if (error) throw error;
      return readTestResult(data);
    },
  });
}

/** Record that the caller opened a test alert's link (the confirmTest URL parameter). */
export function useConfirmTestPage() {
  const queryClient = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: async testId => {
      const { error } = await pageTestDb.rpc('confirm_operator_page_test', {
        p_test_id: testId,
      });
      if (error) throw error;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: LAST_PAGE_CONFIRMATION_QUERY_KEY });
    },
  });
}

/** What opening a test alert's link did, for the card to report. */
export type TestConfirmationState = 'idle' | 'pending' | 'confirmed' | 'refused';

/**
 * Records the confirmation once when /admin/health opens from a test alert's link
 * (?confirmTest=<id>), then drops the parameter. Called by the page itself, above its
 * loading, error and loaded layouts: the card remounts as the board moves between them,
 * and a cold open must still show the result (a refused one included).
 */
export function useConfirmTestFromLink(): TestConfirmationState {
  const { searchParams, patch } = useListUrlParams();
  const testId = searchParams.get('confirmTest');
  const confirm = useConfirmTestPage();
  const handled = useRef<string | null>(null);
  const { mutate } = confirm;

  useEffect(() => {
    if (!testId || handled.current === testId) return;
    handled.current = testId;
    mutate(testId);
    patch({ confirmTest: null });
  }, [testId, mutate, patch]);

  if (confirm.isPending) return 'pending';
  if (confirm.isSuccess) return 'confirmed';
  if (confirm.isError) return 'refused';
  return 'idle';
}
