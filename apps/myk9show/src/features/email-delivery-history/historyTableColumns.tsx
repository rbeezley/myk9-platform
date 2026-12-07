import { Link } from 'react-router-dom';
import type { ColumnDef } from '@/components/ui/data-table';
import { ViewEmailButton } from './EmailContentDialog';
import { StatusIcon } from './StatusIcon';
import {
  formatAttemptTime,
  getEmailDeliveryStatusPresentation,
  type EmailDeliveryHistoryRow,
  type EmailDeliveryStatus,
} from './readModel';

/** Needs attention first, then unknown, then waiting, then delivered. */
const STATUS_RANK: Record<EmailDeliveryStatus, number> = {
  bounced: 0,
  failed: 0,
  complained: 0,
  unavailable: 1,
  sent: 2,
  delivered: 3,
};

export function isNeedsAttention(row: EmailDeliveryHistoryRow): boolean {
  return STATUS_RANK[row.status] === 0;
}

/** Needs attention first, then newest. */
export const DEFAULT_HISTORY_SORTING = [
  { id: 'status', desc: false },
  { id: 'sent', desc: true },
];

export const historyTableColumns: ColumnDef<EmailDeliveryHistoryRow, unknown>[] = [
  {
    id: 'status',
    header: 'Status',
    accessorFn: row => row.statusLabel,
    sortingFn: (a, b) => STATUS_RANK[a.original.status] - STATUS_RANK[b.original.status],
    cell: ({ row }) => {
      const email = row.original;
      const presentation = getEmailDeliveryStatusPresentation(email.status);
      return (
        <div className="flex items-start gap-2">
          <StatusIcon status={presentation.kind} />
          <div>
            <p className="font-medium">{email.statusLabel}</p>
            {isNeedsAttention(email) ? (
              <p className="mt-0.5 text-sm text-muted-foreground">
                {email.failureSummary ?? presentation.description}
              </p>
            ) : null}
          </div>
        </div>
      );
    },
  },
  { id: 'type', header: 'Email type', accessorFn: row => row.typeLabel },
  {
    id: 'recipient',
    header: 'Recipient',
    accessorFn: row => row.recipient,
    cell: ({ row }) => <span className="break-words">{row.original.recipient}</span>,
  },
  {
    id: 'sent',
    header: 'Sent',
    accessorFn: row => row.attemptedAt,
    sortingFn: (a, b) =>
      Date.parse(a.original.attemptedAt) - Date.parse(b.original.attemptedAt) || 0,
    meta: {
      searchValue: (row: unknown) =>
        formatAttemptTime((row as EmailDeliveryHistoryRow).attemptedAt),
    },
    cell: ({ row }) => (
      <time dateTime={row.original.attemptedAt} className="whitespace-nowrap text-sm">
        {formatAttemptTime(row.original.attemptedAt)}
      </time>
    ),
  },
  {
    id: 'actions',
    header: () => <span className="sr-only">Actions</span>,
    enableSorting: false,
    meta: { interactive: true },
    cell: ({ row }) => {
      const email = row.original;
      return (
        <div className="flex flex-wrap items-center gap-x-4">
          <ViewEmailButton emailLogId={email.id} label={email.typeLabel} />
          {isNeedsAttention(email) && email.recoveryHref ? (
            <Link
              to={email.recoveryHref}
              className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              Review this email
            </Link>
          ) : null}
        </div>
      );
    },
  },
];
