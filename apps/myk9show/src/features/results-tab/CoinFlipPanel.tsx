import { useMemo } from 'react';

import type { ResultsClassRow } from './buildResultsClassRows';
import { CoinFlipDialog, type CoinFlipGroupsState } from './CoinFlipDialog';
import { scoreSignature } from '@/features/placements/localPlacementStore';
import { coinFlipAction, deriveClassTies } from './coinFlipRows';
import { useRecordCoinFlip } from './useRecordCoinFlip';

interface CoinFlipPanelProps {
  showId: string;
  /** The selected class; the dialog exists only for one. */
  row: ResultsClassRow;
  isNationals: boolean | null;
  rankingKeyState: CoinFlipGroupsState;
  onRetry: () => void;
  online: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * MYK9-1473: the coin flip dialog for the selected class. Its tie groups are derived from the
 * class's replicated rows (recorded ones included, so a wrong winner can be corrected), and it
 * stays closed unless the class actually owes or may change a flip.
 */
export function CoinFlipPanel({
  showId,
  row,
  isNationals,
  rankingKeyState,
  onRetry,
  online,
  open,
  onOpenChange,
}: CoinFlipPanelProps) {
  const coinFlip = useRecordCoinFlip(showId);
  const groups = useMemo(() => deriveClassTies(row.tieEntries, isNationals), [isNationals, row]);
  return (
    <CoinFlipDialog
      key={row.id}
      open={open && coinFlipAction(row) !== null}
      onOpenChange={onOpenChange}
      className={row.name}
      groups={groups}
      groupsState={rankingKeyState}
      onRetry={onRetry}
      online={online}
      saving={coinFlip.isPending}
      onSave={orders =>
        coinFlip
          .save({
            classId: row.id,
            trialId: row.trialId,
            className: row.name,
            orders,
            baselines: groups.map(group =>
              group.recorded ? group.entries.map(entry => entry.entryId) : null
            ),
            online,
            scores: Object.fromEntries(
              row.tieEntries.map(entry => [
                entry.entryId,
                scoreSignature({
                  faults: entry.faults,
                  points: entry.pointsEarned,
                  time: entry.timeSeconds,
                }),
              ])
            ),
          })
          .then(() => onOpenChange(false))
          .catch(() => undefined)
      }
    />
  );
}
