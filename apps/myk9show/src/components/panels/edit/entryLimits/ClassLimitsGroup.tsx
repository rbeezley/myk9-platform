import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatTrialLabel } from '@myk9/core';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useShowClassRows } from '@/hooks/queries/useShowClassRows';
import { queryKeys } from '@/lib/queryClient';
import { replicatedClassesTable } from '@/services/replication';
import type { Trial } from '@/components/trials/types/trial.types';
import { pluralize } from '@/utils/pluralize';
import { useOptionalReplicationSyncActions } from '@/hooks/useOptionalReplicationSyncActions';
import { useStagedCard } from '../stagedCards';
import { LimitGroup } from './LimitGroup';
import { LimitRow } from './LimitRow';
import { limitTextToSave, trialLimitText } from '../trialEntryLimitText';
import { changedLimits, isLimitText } from './limitText';
import { refreshAvailability } from './refreshAvailability';
import { useLimitDrafts } from './useLimitDrafts';

interface ClassRow {
  id: string;
  trialId: string;
  name: string;
  limit: number | null;
}

/** "Classes": one foldable list per trial, with the same limit Edit class sets. */
export function ClassLimitsGroup({ showId, trials }: { showId: string; trials: Trial[] }) {
  const queryClient = useQueryClient();
  const sync = useOptionalReplicationSyncActions();
  const rows = useShowClassRows({
    showId,
    trialId: 'all',
    trialIds: trials.map(trial => trial.id),
  });
  const classes: ClassRow[] = (rows.data ?? []).map(row => ({
    id: String(row.id),
    trialId: String(row.trial_id),
    name: String(row.name ?? ''),
    limit: (row.max_entries as number | null | undefined) ?? null,
  }));
  const { drafts, set, clear } = useLimitDrafts();
  const changed = changedLimits(drafts, new Map(classes.map(cls => [cls.id, cls.limit])));
  const [openId, setOpenId] = useState<string | null>(null);
  const [fillText, setFillText] = useState('');

  const { cardRef } = useStagedCard({
    label: 'Class limits',
    dirty: changed.length > 0,
    save: async () => {
      for (const [id, limit] of changed) {
        // An explicit undefined reaches the row as NULL: the limit is cleared.
        await replicatedClassesTable.updateClass(id, { maxEntries: limit ?? undefined });
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.showClasses(showId) });
      const saved = classes.filter(cls => changed.some(([id]) => id === cls.id));
      await refreshAvailability(
        queryClient,
        showId,
        sync,
        saved.map(cls => cls.trialId)
      );
      clear();
    },
  });

  const textOf = (cls: ClassRow) => drafts.get(cls.id) ?? trialLimitText(cls.limit);

  return (
    <LimitGroup title="Classes" cardRef={cardRef}>
      <p className="py-1 text-sm text-muted-foreground">
        Optional. Blank means no limit for that class.
      </p>
      {rows.isError && (
        <p role="alert" className="py-2 text-sm text-destructive">
          Couldn’t load the classes. Close Edit show and open it again.
        </p>
      )}
      {trials.map(trial => {
        const mine = classes.filter(cls => cls.trialId === trial.id);
        const label = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
        const empty = mine.filter(cls => limitTextToSave(textOf(cls)) === null);
        const limited = mine.length - empty.length;
        const open = openId === trial.id;
        const Chevron = open ? ChevronDown : ChevronRight;
        return (
          <div key={trial.id} className="mt-2 rounded-xl border">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => {
                setFillText('');
                setOpenId(open ? null : trial.id);
              }}
              className="flex min-h-14 w-full items-center gap-2 rounded-xl px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Chevron className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <span className="block text-sm font-semibold">{label}</span>
                {rows.isSuccess && (
                  <span className="block text-sm text-muted-foreground">
                    {mine.length} {pluralize(mine.length, 'class', 'classes')} ·{' '}
                    {limited === 0 ? 'no limits' : `${limited} with a limit`}
                  </span>
                )}
              </span>
            </button>
            {open && (
              <div className="border-t px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 pb-1">
                  <span className="text-sm text-muted-foreground">Fill empty classes with</span>
                  <Input
                    inputMode="numeric"
                    autoComplete="off"
                    aria-label={`Fill empty classes in ${label} with`}
                    className="w-24"
                    value={fillText}
                    onChange={event => {
                      if (isLimitText(event.target.value)) setFillText(event.target.value);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="touch"
                    disabled={fillText === '' || empty.length === 0}
                    onClick={() => {
                      set(empty.map(cls => [cls.id, fillText]));
                      setFillText('');
                    }}
                  >
                    Fill
                  </Button>
                </div>
                <div className="grid gap-x-6 lg:grid-cols-2">
                  {mine.map(cls => (
                    <LimitRow
                      key={cls.id}
                      label={cls.name}
                      ariaLabel={`Entry limit for ${cls.name}, ${label}`}
                      value={textOf(cls)}
                      onChange={text => set([[cls.id, text]])}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </LimitGroup>
  );
}
