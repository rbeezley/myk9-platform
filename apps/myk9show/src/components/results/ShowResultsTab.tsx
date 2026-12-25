/**
 * ShowResultsTab — renders inside ShowDetailsPage's "Results" tab.
 * Contains sub-tabs: Podium (existing results), Show Stats, Judge Stats.
 */

import { isResultFinal } from '@myk9/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useEffect } from 'react';
import { Trophy, BarChart3, Scale, Medal } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { EmptyState } from '@/components/common/EmptyState';
import {
  PrimaryTabs,
  PrimaryTabsContent,
  type PrimaryTabDef,
} from '@/components/common/PrimaryTabs';
import { ListFilterBar, ListResultLine, LIST_LINK_BUTTON } from '@/components/list-toolkit';
import { PodiumCard } from './PodiumCard';
import { PendingClassesList } from './PendingClassesList';
import {
  RESULTS_FILTER_KEYS,
  deriveClassFilterOptions,
  derivePendingClasses,
  deriveShowTrials,
  filterClasses,
  sortByTrial,
} from './resultsClassFilters';
import { ShowStatsFilterBar } from '@/components/analytics/ShowStatsFilterBar';
import { useListUrlParams } from '@/hooks/useListUrlParams';
import { useShowClassProgress } from '@/hooks/queries/useShowClassProgress';
import { useShowStatsFilters } from '@/hooks/useShowStatsFilters';
import type { StatsFilterOptions } from '@/components/analytics/analytics-filters';
import {
  useShowResults,
  showResultsQueryKey,
  type ClassResult,
} from '@/hooks/queries/useShowResults';
import { useVisibleResultFields, deriveClassState } from '@/hooks/useVisibleResultFields';
import { queryKeys } from '@/lib/queryClient';
import {
  useShowStatsAvailability,
  type ShowStatsAvailability,
} from '@/hooks/queries/useShowStatsAvailability';
import { useShowJudges } from '@/hooks/queries/useShowJudges';
import { useShowQuery } from '@/hooks/queries/useShowsDatabase';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { SuspenseWrapper } from '@/routes/utils/SuspenseWrapper';

// Lazy: the stats sub-tabs pull in the charts library, which a visitor on the podium view never needs.
const ShowStatsSubTab = lazyWithRetry(() =>
  import('@/components/analytics/ShowStatsSubTab').then(m => ({ default: m.ShowStatsSubTab }))
);
const JudgeStatsSubTab = lazyWithRetry(() =>
  import('@/components/analytics/JudgeStatsSubTab').then(m => ({ default: m.JudgeStatsSubTab }))
);

interface VisibilityGatedPodiumCardProps {
  cls: ClassResult;
  showId: string;
  trialName?: string | undefined;
}

function VisibilityGatedPodiumCard({ cls, showId, trialName }: VisibilityGatedPodiumCardProps) {
  const classState = deriveClassState('completed', cls.resultsReleasedAt);
  const { showPlacement, isLoading } = useVisibleResultFields(
    showId,
    cls.trialId,
    cls.classId,
    classState
  );

  if (isLoading) {
    return (
      <Card className="overflow-hidden">
        <PlainCardHeading className={cls.className} trialName={trialName} />
        <div className="flex items-center justify-center p-6">
          <LoadingSpinner />
        </div>
      </Card>
    );
  }

  if (!showPlacement) {
    return (
      <Card className="overflow-hidden">
        <PlainCardHeading className={cls.className} trialName={trialName} />
        <div className="flex items-center justify-center p-6 text-sm text-muted-foreground">
          Results pending review
        </div>
      </Card>
    );
  }

  return (
    <PodiumCard
      classTitle={cls.className}
      trialName={trialName}
      placements={cls.placements}
      isPreliminary={!isResultFinal(cls.resultsReleasedAt, cls.judgeSignedOffAt)}
    />
  );
}

function PlainCardHeading({
  className,
  trialName,
}: {
  className: string;
  trialName?: string | undefined;
}) {
  return (
    <div className="border-b bg-muted/40 px-4 py-2.5">
      <h3 className="text-sm font-semibold tracking-tight">{className}</h3>
      {trialName && <p className="text-xs text-muted-foreground">{trialName}</p>}
    </div>
  );
}

const EMPTY_OPTIONS: StatsFilterOptions = {
  breed: [],
  judge: [],
  date: [],
  trial: [],
  element: [],
  level: [],
};

interface ResultsEmptyStateCopy {
  title: string;
  description: string;
}

function getResultsEmptyStateCopy(
  availability: ShowStatsAvailability | undefined,
  showKnown: boolean
): ResultsEmptyStateCopy {
  // Without the show (offline, failed read) it may be cancelled, so promise nothing.
  if (!showKnown) return { title: 'No results yet', description: '' };

  if (!availability?.hasEntries) {
    return {
      title: 'No results yet',
      description: 'Results will appear here once classes are scored and posted.',
    };
  }

  if (!availability.hasScoredEntries) {
    return {
      title: 'Scoring has not posted yet',
      description: 'This show has entries, but no scored runs are available yet.',
    };
  }

  return {
    title: 'Placements are being reviewed',
    description: 'Placements will appear here after the secretary posts them.',
  };
}

interface PodiumContentProps {
  showId: string;
  availability: ShowStatsAvailability | undefined;
  showKnown: boolean;
}

function PodiumContent({ showId, availability, showKnown }: PodiumContentProps) {
  const { data: results = [], isLoading, error, refetch } = useShowResults(showId);
  const {
    data: classProgress = [],
    isLoading: progressLoading,
    isError: progressError,
    refetch: refetchProgress,
  } = useShowClassProgress(showId);
  const [search, setSearch] = useState('');
  const { filters, setFilter, clearFilters } = useShowStatsFilters();

  // The tab's one clock: every tick refetches the podium and the progress together, so a later
  // placement correction on an already-released class reaches the podium too.
  const queryClient = useQueryClient();
  useEffect(() => {
    const timer = setInterval(() => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: showResultsQueryKey(showId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.showClassProgress(showId) }),
      ]);
    }, PROGRESS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [queryClient, showId]);

  // Narrowing happens here, after useShowResults/useVisibleResultFields own what may be shown.
  const pendingAll = useMemo(() => derivePendingClasses(classProgress), [classProgress]);
  const trials = useMemo(() => deriveShowTrials(classProgress), [classProgress]);
  const options = useMemo(
    () => deriveClassFilterOptions([...results, ...pendingAll], classProgress),
    [results, pendingAll, classProgress]
  );
  const query = search.trim().toLowerCase();
  const matchesSearch = (cls: { className: string }) =>
    !query || cls.className.toLowerCase().includes(query);
  const pending = useMemo(
    () => sortByTrial(filterClasses(pendingAll, filters).filter(matchesSearch), trials),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pendingAll, filters, query, trials]
  );

  const filtered = useMemo(
    () => sortByTrial(filterClasses(results, filters).filter(matchesSearch), trials),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [results, filters, query, trials]
  );

  const withPlacements = filtered;

  const hasActiveFilters =
    search.trim() !== '' || RESULTS_FILTER_KEYS.some(key => filters[key] !== null);

  const clearAll = () => {
    setSearch('');
    clearFilters(RESULTS_FILTER_KEYS);
  };

  // The trial names come with the progress read; without waiting, cards would appear unnamed
  // and then reorder.
  if (isLoading || progressLoading) {
    return <LoadingSpinner message="Loading results..." />;
  }

  if (error) {
    return (
      <EmptyState
        icon={Trophy}
        title="Error loading results"
        action={{ label: 'Try again', onClick: () => refetch() }}
      />
    );
  }

  const emptyState =
    results.length === 0 ? getResultsEmptyStateCopy(availability, showKnown) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2">
        <ListFilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by class name..."
          fields={[]}
        />
        <ShowStatsFilterBar
          keys={RESULTS_FILTER_KEYS}
          filters={filters}
          options={{ ...EMPTY_OPTIONS, ...options }}
          onChange={setFilter}
          onClearAll={clearAll}
        />
        <ListResultLine
          shown={withPlacements.length}
          total={results.length}
          noun={['class', 'classes']}
          filtered={hasActiveFilters}
          onShowAll={clearAll}
        />
      </div>

      {emptyState ? (
        <EmptyState
          icon={Trophy}
          title={emptyState.title}
          description={emptyState.description}
          action={null}
        />
      ) : withPlacements.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {withPlacements.map(cls => (
            <VisibilityGatedPodiumCard
              key={cls.classId}
              cls={cls}
              showId={showId}
              trialName={trials.get(cls.trialId)}
            />
          ))}
        </div>
      ) : (
        <div className="py-8 text-center text-muted-foreground">
          <p>No results match the current filters.</p>
        </div>
      )}

      {progressError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <span>Pending classes could not be loaded.</span>
          <button type="button" className={LIST_LINK_BUTTON} onClick={() => refetchProgress()}>
            Try again
          </button>
        </div>
      ) : (
        <PendingClassesList classes={pending} trials={trials} />
      )}
    </div>
  );
}

/** The one clock for the tab: Pending and the podium refresh together on this interval. */
const PROGRESS_REFRESH_MS = 30 * 1000;

const RESULTS_VIEW_PARAM = 'resultsView';

interface ShowResultsTabProps {
  showId: string;
  /** The status the surrounding page already shows, so the tab never disagrees with its header. */
  showStatus?: string | undefined;
}

export function ShowResultsTab({ showId, showStatus }: ShowResultsTabProps) {
  const { data: availability } = useShowStatsAvailability(showId);
  const { data: judges } = useShowJudges(showId);
  const { data: show, isLoading: showLoading } = useShowQuery(showId);
  const status = showStatus ?? show?.status;
  const cancelled = status === 'cancelled';

  const hasScoredEntries = availability?.hasScoredEntries ?? false;
  // Judge Stats says statistics are on the way, so a cancelled (or still loading) show has none.
  const hasJudges = (judges || []).length > 0 && !(showLoading && !status) && !cancelled;

  const subTabDefs: PrimaryTabDef[] = useMemo(
    () => [
      { id: 'podium', label: 'Podium', icon: Medal },
      ...(hasScoredEntries ? [{ id: 'show-stats', label: 'Show Stats', icon: BarChart3 }] : []),
      ...(hasJudges ? [{ id: 'judge-stats', label: 'Judge Stats', icon: Scale }] : []),
    ],
    [hasScoredEntries, hasJudges]
  );

  // The sub-tab lives in the URL beside the filters, so a copied Show Stats link reopens it.
  const { searchParams, patch } = useListUrlParams();
  const requested = searchParams.get(RESULTS_VIEW_PARAM);
  const activeSubTab = subTabDefs.some(tab => tab.id === requested) ? requested! : 'podium';
  const setActiveSubTab = (id: string) =>
    patch({ [RESULTS_VIEW_PARAM]: id === 'podium' ? null : id });

  return (
    <PrimaryTabs tabs={subTabDefs} value={activeSubTab} onValueChange={setActiveSubTab}>
      <PrimaryTabsContent value="podium">
        {/* Wait for the show: its status decides whether results are still to come. */}
        {showLoading && !status ? (
          <LoadingSpinner message="Loading results..." />
        ) : cancelled ? (
          // The public results view drops cancelled shows: no podium, nothing pending.
          <EmptyState
            icon={Trophy}
            title="This show was cancelled"
            description="Placements for the whole show are not published for a cancelled show."
            action={null}
          />
        ) : (
          <PodiumContent showId={showId} availability={availability} showKnown={!!status} />
        )}
      </PrimaryTabsContent>

      {hasScoredEntries && (
        <PrimaryTabsContent value="show-stats">
          <SuspenseWrapper>
            <ShowStatsSubTab showId={showId} />
          </SuspenseWrapper>
        </PrimaryTabsContent>
      )}

      {hasJudges && (
        <PrimaryTabsContent value="judge-stats">
          <SuspenseWrapper>
            <JudgeStatsSubTab showId={showId} />
          </SuspenseWrapper>
        </PrimaryTabsContent>
      )}
    </PrimaryTabs>
  );
}
