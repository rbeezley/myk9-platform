import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { formatTrialLabel } from '@myk9/core';
import { useTrialEntries } from '@/hooks/queries/useTrialEntries';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import { queryKeys } from '@/lib/queryClient';
import { replicatedTrialsTable } from '@/services/replication';
import type { Trial } from '@/components/trials/types/trial.types';
import { pluralize } from '@/utils/pluralize';
import { useOptionalReplicationSyncActions } from '@/hooks/useOptionalReplicationSyncActions';
import { countSeatHoldingEntries } from '@/utils/waitlistCountSelectors';
import { useStagedCard } from '../stagedCards';
import { LimitGroup } from './LimitGroup';
import { LimitRow } from './LimitRow';
import { trialLimitText } from '../trialEntryLimitText';
import { changedLimits } from './limitText';
import { refreshAvailability } from './refreshAvailability';
import { useLimitDrafts } from './useLimitDrafts';

function TrialRow({
  trial,
  value,
  onChange,
}: {
  trial: Trial;
  value: string;
  onChange: (text: string) => void;
}) {
  const { data: entries } = useTrialEntries(trial.id);
  const count = useMemo(
    () =>
      entries &&
      countSeatHoldingEntries(entries.map(entry => ({ entryStatus: entry.entry_status }))),
    [entries]
  );
  const label = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
  const day = trial.trialDate ? formatWeekdayMonthDay(trial.trialDate) : '';
  return (
    <LimitRow
      label={label}
      ariaLabel={`Entry limit for ${label}`}
      detail={[day, count !== undefined && `${count} ${pluralize(count, 'entry', 'entries')}`]
        .filter(Boolean)
        .join(' · ')}
      value={value}
      onChange={onChange}
    />
  );
}

/** "Trials": the same limit Edit Trial sets (MYK9-3672), saved to the device first. */
export function TrialLimitsGroup({ showId, trials }: { showId: string; trials: Trial[] }) {
  const queryClient = useQueryClient();
  const sync = useOptionalReplicationSyncActions();
  const { drafts, set, clear } = useLimitDrafts();
  const changed = changedLimits(
    drafts,
    new Map(trials.map(trial => [trial.id, trial.maxTotalEntries ?? null]))
  );
  const { cardRef } = useStagedCard({
    label: 'Trial limits',
    dirty: changed.length > 0,
    save: async () => {
      for (const [id, limit] of changed) {
        // An explicit undefined reaches the row as NULL: the limit is cleared.
        await replicatedTrialsTable.updateTrial(id, { maxTotalEntries: limit ?? undefined });
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.showTrials(showId) });
      await refreshAvailability(
        queryClient,
        showId,
        sync,
        changed.map(([id]) => id)
      );
      clear();
    },
  });

  return (
    <LimitGroup title="Trials" cardRef={cardRef}>
      {trials.map(trial => (
        <TrialRow
          key={trial.id}
          trial={trial}
          value={drafts.get(trial.id) ?? trialLimitText(trial.maxTotalEntries)}
          onChange={text => set([[trial.id, text]])}
        />
      ))}
    </LimitGroup>
  );
}
