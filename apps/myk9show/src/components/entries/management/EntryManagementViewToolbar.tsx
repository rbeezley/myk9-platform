/**
 * The Entries tab toolbar (docs/plan-entries-filter-button.md): a quiet search, one Filter button
 * for Status, Trial and Class, the applied filters as plain sentences, and the result line.
 * Everything else the page holds is in the header Actions menu (MYK9-1594). The exception lists
 * (Pulls, Move-ups, ...) are their own views and draw no toolbar.
 */
import { useMemo, useRef } from 'react';
import { CircleHelp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { MASTER_DETAIL_QUERY } from '@/components/layout/MasterDetailLayout';
import {
  ListAppliedFilters,
  ListFilterMenu,
  ListResultLine,
  ListSearchField,
  ListToolbarLayout,
} from '@/components/list-toolkit';
import type { useEntryManagementCockpit } from '@/hooks/useEntryManagementCockpit';
import type {
  EntryManagementTrial,
  useEntryManagementTrialClasses,
} from '@/hooks/useEntryManagementTrialScope';
import { countFormsByTrialAndClass } from './entryManagementFilterCounts';
import { buildEntryManagementFilterFields } from './entryManagementFilterFields';

type Cockpit = ReturnType<typeof useEntryManagementCockpit>;
type TrialClasses = ReturnType<typeof useEntryManagementTrialClasses>;

interface EntryManagementViewToolbarProps {
  cockpit: Pick<
    Cockpit,
    'state' | 'groups' | 'queueCounts' | 'setQueues' | 'setScope' | 'setSearch'
  >;
  trials: readonly EntryManagementTrial[];
  trialsLoaded: boolean;
  classes: Pick<
    TrialClasses,
    'trialClasses' | 'classesLoaded' | 'classTrialById' | 'knownClassIds'
  >;
  onClearAll: () => void;
  /**
   * Distinct forms on screen after every filter, and in the whole show (never a sum of queues).
   * Null until the entries have loaded successfully: no sentence before then.
   */
  result: { shown: number; total: number } | null;
}

export function EntryManagementViewToolbar({
  cockpit,
  trials,
  trialsLoaded,
  classes,
  onClearAll,
  result,
}: EntryManagementViewToolbarProps) {
  const { state } = cockpit;
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const entriesLoaded = result !== null;
  const filterCounts = useMemo(
    () =>
      entriesLoaded
        ? countFormsByTrialAndClass(
            cockpit.groups,
            classes.knownClassIds ? classes.classTrialById : undefined
          )
        : null,
    [classes.classTrialById, classes.knownClassIds, cockpit.groups, entriesLoaded]
  );
  const filterFields = buildEntryManagementFilterFields({
    state,
    trials,
    trialsLoaded,
    trialClasses: classes.trialClasses,
    classesLoaded: classes.classesLoaded,
    classTrialById: classes.classTrialById,
    counts: filterCounts,
    onScopeChange: cockpit.setScope,
    queueCounts: cockpit.queueCounts,
    onQueuesChange: cockpit.setQueues,
  });
  // From lg: search and Filter on one row, and the count only once the list is narrowed, because
  // the queue is the work. On a phone or tablet the one row does not fit, so they stack.
  const singleRow = useMediaQuery(MASTER_DETAIL_QUERY);
  const filtered =
    state.search.trim() !== '' ||
    !(state.queues.length === 1 && state.queues[0] === 'all') ||
    state.trialIds.length > 0 ||
    state.classIds.length > 0;

  return (
    <div className="min-w-0">
      <ListToolbarLayout
        compact={singleRow}
        viewTabs={null}
        filterBar={
          // From lg the search is a fixed-width field; below it the group fills the row.
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 lg:flex-none lg:flex-nowrap">
            <ListSearchField
              value={state.search}
              onChange={cockpit.setSearch}
              placeholder="Search entry forms"
              // Finding an entry is this tab's main job: a full field on a phone, never the icon.
              alwaysOpen
              // Wide enough that the long placeholder is not cut off mid-phrase (MYK9-3105, MYK9-3247: the
              // placeholder plus the field's icon and clear padding needs 15rem; at 12rem a 390px
              // phone clipped it to "Search entry for", so the field now takes its own row there).
              // Never wider than the row, though: with enlarged text 15rem passes the screen edge
              // (MYK9-3342), and a field that fits is better than a page that scrolls sideways.
              className="min-w-[min(15rem,100%)] flex-1 lg:w-96 lg:flex-none xl:w-[28rem]"
            />
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0"
                  aria-label="What search covers"
                >
                  <CircleHelp className="h-4 w-4" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] text-sm" align="start">
                Search finds an exhibitor, dog, handler, armband, confirmation number or class,
                across the whole show.
              </PopoverContent>
            </Popover>
            <ListFilterMenu fields={filterFields} triggerRef={filterButtonRef} />
          </div>
        }
        appliedFilters={
          <ListAppliedFilters
            fields={filterFields}
            onClearAll={onClearAll}
            alsoNarrowed={state.search.trim() !== ''}
            // A search covers the whole show, so the chips are shown paused, not as if applied.
            suspended={state.search.trim() !== ''}
            focusTargetRef={filterButtonRef}
          />
        }
        resultLine={
          result ? (
            <ListResultLine
              shown={result.shown}
              total={result.total}
              noun={['form', 'forms']}
              filtered={filtered}
              onShowAll={onClearAll}
              quietWhenUnfiltered={singleRow}
            />
          ) : null
        }
      />
    </div>
  );
}
