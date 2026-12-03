import { Badge } from '@/components/ui/badge';
import { NOT_RECORDED_LABEL } from '@/lib/format/fallbackLabels';
import { Card, CardContent } from '@/components/ui/card';
import { StatusIcon } from '@/components/status';
import { formatEntryDateTime } from '@/lib/format/dates';
import {
  PULL_REFUND_NOTE,
  WITHDRAW_REFUND_NOTE,
  withdrawalReasonLabel,
} from '@/features/registries';
import {
  classifyEntryRemoval,
  describeEntryRemovalKind,
  type EntryRemovalKind,
} from '@/features/payments/pullReconciliation';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PullReconciliationActions } from './PullReconciliationActions';
import { formatTrialLabel } from './entryFormTrialSummary';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { armbandAccessibleName } from '@/utils/armbandUtils';

interface PullReconciliationCardProps {
  entry: EntryManagementEntry;
  onOpenRefund: (entry: EntryManagementEntry) => void;
  onResolved: () => void;
}

/**
 * Pull-timing chip.
 *
 * Uses the semantic `--success` / `--warning` tokens rather than raw Tailwind
 * palette classes. The previous `bg-green-50` / `bg-orange-50` / `bg-gray-50`
 * backgrounds are fixed near-white at every theme, so in dark mode these were
 * the only glaring light patches on the page -- the project watchlist's first
 * entry, in its light-only direction.
 */
function PullTimingBadge({ pullTiming }: { pullTiming: EntryManagementEntry['pullTiming'] }) {
  if (pullTiming === 'before_close') {
    return (
      <Badge variant="outline" className="bg-success/10 text-success">
        Before close
      </Badge>
    );
  }
  if (pullTiming === 'after_close') {
    return (
      <Badge variant="outline" className="bg-warning/10 text-warning">
        After close
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="bg-muted text-muted-foreground">
      Timing unknown
    </Badge>
  );
}

/**
 * MYK9-632: WHICH act the row records, and whose rules decide its refund.
 * A pull is the club's call; a withdrawal carrying a recognised reason is the
 * premium's. Same queue, same refund controls, different sentence — the
 * secretary must not have to guess which one they are looking at.
 */
function removalSummary(entry: EntryManagementEntry, kind: EntryRemovalKind): string {
  const reason = withdrawalReasonLabel(entry.withdrawalReasonCode);
  // MYK9-2683: the refund sentence is the premium's own (the dialog prints the same policy text),
  // so the pane never words the refund rule differently from what the exhibitor read.
  if (kind === 'withdrawn' && reason) {
    return `Withdrawn · ${reason} · ${WITHDRAW_REFUND_NOTE}`;
  }
  // MYK9-2099: a paid secretary removal or no-show, named with the removal words the counts use.
  // MYK9-2683: no refund sentence. The premium's rules cover a pull and a withdrawal, not a
  // secretary removal or a no-show, so promising either rule here would be a rule nobody wrote
  // (as `removalSummaryLine` stays silent on a codeless withdrawal).
  if (kind === 'removed' || kind === 'absent') {
    return capitalize(describeEntryRemovalKind(kind));
  }
  return `Pulled · ${PULL_REFUND_NOTE}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The date beside the row: when it was pulled, withdrawn or removed. A no-show has none. */
const REMOVED_AT_LABEL: Record<EntryRemovalKind, string | null> = {
  pulled: 'Pulled',
  withdrawn: 'Withdrawn',
  removed: 'Removed',
  absent: null,
};

export function PullReconciliationCard({
  entry,
  onOpenRefund,
  onResolved,
}: PullReconciliationCardProps) {
  const entryClass = entry.classes[0];
  const trialLabel = formatTrialLabel(entryClass?.trialDate, entryClass?.trialNumber);
  const kind =
    classifyEntryRemoval({
      entryStatus: entry.rawEntryStatus,
      withdrawalReasonCode: entry.withdrawalReasonCode,
    }) ?? 'pulled';
  const removedAtLabel = REMOVED_AT_LABEL[kind];
  return (
    <Card className="transition-colors hover:bg-muted/50">
      <CardContent className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
              <StatusIcon family="entry" status="pulled" decorative />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-medium">{entry.dogName || 'Unknown Dog'}</span>
                {armbandAccessibleName(entry.armbandNumber) && (
                  <ArmbandBadge
                    armband={entry.armbandNumber}
                    srLabel
                    className="h-6 min-w-6 text-xs"
                  />
                )}
              </div>
              <div className="text-sm text-muted-foreground">
                {trialLabel && `${trialLabel} · `}
                {entryClass?.number && `#${entryClass.number} - `}
                {entryClass?.name}
              </div>
              <div className="text-xs text-muted-foreground">{removalSummary(entry, kind)}</div>
              {entry.pullReason && (
                <div className="text-xs italic text-muted-foreground">{entry.pullReason}</div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {/* Pull timing drives the club-discretion default for a PULL only. A
                withdrawal's refund follows the premium, and a removal or a
                no-show has no pull date to time, so the before/after-close
                chip would be answering a question nobody asked of it. */}
            {kind === 'pulled' && <PullTimingBadge pullTiming={entry.pullTiming} />}
            {removedAtLabel && (
              <div className="text-sm text-muted-foreground">
                {removedAtLabel}: {formatEntryDateTime(entry.pulledAt) || NOT_RECORDED_LABEL}
              </div>
            )}
            <PullReconciliationActions
              entry={entry}
              onOpenRefund={onOpenRefund}
              onResolved={onResolved}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
