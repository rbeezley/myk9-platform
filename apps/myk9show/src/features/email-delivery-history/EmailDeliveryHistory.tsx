import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { ListFilterBar, ListResultLine } from '@/components/list-toolkit';
import type { ListFilterField } from '@/components/list-toolkit';
import { DataTable, filterByListSearch } from '@/components/ui/data-table';
import { supabase } from '@/lib/supabase-client';
import type { EmailDeliverySupabaseClient } from './api';
import { fetchAllShowEmailDeliveryHistory } from './loadAllHistory';
import { DEFAULT_HISTORY_SORTING, historyTableColumns } from './historyTableColumns';
import {
  getEmailDeliveryStatusPresentation,
  normalizeEmailDeliveryRow,
  type EmailDeliveryHistoryRow,
} from './readModel';

const STATUS_OPTIONS = [
  { value: 'failed', label: 'Needs attention' },
  { value: 'sent', label: 'Sent — awaiting delivery confirmation' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'unavailable', label: 'Status unavailable' },
];

const statusGroup = (row: EmailDeliveryHistoryRow) =>
  getEmailDeliveryStatusPresentation(row.status).kind;

export function EmailDeliveryHistory({ showId }: { showId: string | null }) {
  const historyQuery = useQuery({
    queryKey: ['show-email-delivery-history', showId],
    queryFn: async () =>
      (
        await fetchAllShowEmailDeliveryHistory({
          supabase: supabase as unknown as EmailDeliverySupabaseClient,
          showId: showId as string,
        })
      ).map(normalizeEmailDeliveryRow),
    enabled: Boolean(showId),
    // Resend webhook updates are the delivery truth. Keep an open history
    // current without adding a second client-side status authority. Server-only,
    // secretary-only, while open: 60 s is current enough (MYK9-1368).
    refetchInterval: 60_000,
  });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [type, setType] = useState<string | null>(null);

  const rows = useMemo(() => historyQuery.data ?? [], [historyQuery.data]);
  const typeOptions = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach(row => counts.set(row.typeLabel, (counts.get(row.typeLabel) ?? 0) + 1));
    return [...counts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, count]) => ({
        value: label,
        label,
        count,
      }));
  }, [rows]);
  const visibleRows = useMemo(
    () =>
      filterByListSearch(rows, historyTableColumns, search).filter(
        row => (!status || statusGroup(row) === status) && (!type || row.typeLabel === type)
      ),
    [rows, search, status, type]
  );

  if (!showId) {
    return (
      <section aria-labelledby="delivery-history-heading" className="rounded-lg border p-4">
        <HistoryHeading />
        <p className="mt-2 text-sm text-muted-foreground">
          Select a show to view its email delivery history.
        </p>
      </section>
    );
  }

  const hasFilters = search.trim() !== '' || status !== null || type !== null;
  const clearAll = () => {
    setSearch('');
    setStatus(null);
    setType(null);
  };
  const fields: ListFilterField[] = [
    {
      key: 'status',
      kind: 'options',
      label: 'Status',
      allLabel: 'All statuses',
      options: STATUS_OPTIONS.map(option => ({
        ...option,
        count: rows.filter(row => statusGroup(row) === option.value).length,
      })),
      value: status,
      onChange: setStatus,
    },
    {
      key: 'type',
      kind: 'options',
      label: 'Email type',
      allLabel: 'All types',
      options: typeOptions,
      value: type,
      onChange: setType,
    },
  ];

  return (
    <section aria-labelledby="delivery-history-heading" className="rounded-lg border p-4">
      <HistoryHeading />
      {historyQuery.isPending ? (
        <p className="mt-4 text-sm text-muted-foreground" role="status">
          Loading email delivery history…
        </p>
      ) : historyQuery.isError ? (
        <div className="mt-4 rounded-md border border-destructive/40 bg-destructive/5 p-3">
          <p className="text-sm text-destructive">
            Email delivery history isn’t available right now. Try again.
          </p>
          <button
            type="button"
            className="mt-3 min-h-11 rounded-md border px-3 text-sm font-medium hover:bg-muted"
            onClick={() => void historyQuery.refetch()}
          >
            Try again
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No show emails have been sent yet.</p>
      ) : (
        <div className="mt-4 space-y-3">
          <ListFilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search recipient or email type"
            fields={fields}
            onClearAll={clearAll}
          />
          <ListResultLine
            shown={visibleRows.length}
            total={rows.length}
            noun={['email', 'emails']}
            filtered={hasFilters}
            onShowAll={clearAll}
          />
          <DataTable
            tableId="emailDeliveryHistory"
            scrollAreaLabel="Email delivery attempts"
            columns={historyTableColumns}
            data={visibleRows}
            getRowId={row => row.id}
            initialSorting={DEFAULT_HISTORY_SORTING}
            pageSize={25}
            noResultsMessage={
              <div>
                <p>No emails match your search or filters.</p>
                <button type="button" className="mt-1 text-sm underline" onClick={clearAll}>
                  Show all emails
                </button>
              </div>
            }
          />
        </div>
      )}
    </section>
  );
}

function HistoryHeading() {
  return (
    <div className="flex items-start gap-3">
      <Mail className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div>
        <h2 id="delivery-history-heading" className="text-base font-semibold">
          Delivery history
        </h2>
        <p className="text-sm text-muted-foreground">
          One row per email attempt. Delivery status comes from the email provider.
        </p>
      </div>
    </div>
  );
}
