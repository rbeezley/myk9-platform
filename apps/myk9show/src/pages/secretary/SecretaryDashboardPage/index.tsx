import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { ScopeType } from '@/types/auth-types';
import { usePendingEntries } from '@/hooks/queries/usePendingEntries';
import { useMissionControlData } from '@/features/pipeline/hooks/useMissionControlData';
import { useMyShows } from '@/hooks/useMyShows';
import { useShowEntryCounts } from '@/hooks/queries/useShowEntryCounts';
import { useTrialStore } from '@/store/trialStore';
import {
  emptyAttentionCounts,
  getEntryAttention,
  type AttentionCounts,
} from '@/features/show-map/attention';
import { DashboardAttentionStrip } from './DashboardAttentionStrip';
import { FirstShowCard } from './FirstShowCard';
import { useFirstShowClub } from './firstShowClub';
import { YourEntriesTodayCard } from './YourEntriesTodayCard';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { MyShowsSection, MyShowsSectionSkeleton } from './MyShowsSection';
import { TasksTab } from './TasksTab';
import { getTodayClassCounts } from './todayClassCounts';
import { PIN_LIMIT_NOTE_ID, type ShowPin } from './ShowPinButton';
import { useCurrentShow } from '@/components/layout/sidebar/useCurrentShow';
import { useCurrentShowPinStore } from '@/components/layout/sidebar/currentShowPinStore';
import { MAX_PINNED_SHOWS } from '@/components/layout/sidebar/currentShow';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function SecretaryDashboardPage() {
  const { firstName, userWithRoles } = useAuthContext();
  // The sidebar's shows are automatic; these pins choose up to two of them (MYK9-1490, MYK9-3561).
  // With only one show to offer there is nothing to choose, so no pin is drawn.
  const { openShows, pinnedShowIds } = useCurrentShow();
  const pin = useCurrentShowPinStore(state => state.pin);
  const unpin = useCurrentShowPinStore(state => state.unpin);
  const pinFor = useMemo(() => {
    const pinnable = new Set(openShows.map(show => show.id));
    const full = pinnedShowIds.length >= MAX_PINNED_SHOWS;
    return (showId: string): ShowPin | undefined => {
      const pinned = pinnedShowIds.includes(showId);
      if (!pinnable.has(showId) || (pinnable.size < 2 && !pinned)) return undefined;
      return {
        pinned,
        full,
        onToggle: () => (pinned ? unpin(showId) : pin(showId, pinnedShowIds)),
      };
    };
  }, [openShows, pinnedShowIds, pin, unpin]);

  const { shows, isLoading: showsLoading } = useMissionControlData();

  const { today, upcoming, draft, past, attentionNeeded: showAttentionItems } = useMyShows(shows);

  const { data: pendingEntries = [], isError: pendingEntriesError } = usePendingEntries();

  const attentionByShow = useMemo(() => {
    const map = new Map<string, { showName: string; counts: AttentionCounts }>();
    const managedShowIds = new Set(shows.map(show => show.id));
    for (const entry of pendingEntries) {
      if (!managedShowIds.has(entry.showId)) continue;
      let bucket = map.get(entry.showId);
      if (!bucket) {
        bucket = { showName: entry.showName, counts: emptyAttentionCounts() };
        map.set(entry.showId, bucket);
      }
      const reason = getEntryAttention(entry);
      if (reason) {
        bucket.counts[reason]++;
        bucket.counts.total++;
      }
    }
    return map;
  }, [pendingEntries, shows]);

  const todayShowIds = new Set(today.map(show => show.id));
  const attentionNeeded = [
    ...[...attentionByShow.entries()].flatMap(([showId, { showName, counts }]) => {
      const rows: Array<{
        showId: string;
        showName: string;
        kind: 'info' | 'urgent';
        tier?: 'today';
        text: string;
        href: string;
        choice?: 'review-entries';
      }> = [];
      if (counts.pending_review > 0) {
        rows.push({
          showId,
          showName,
          kind: 'info',
          // A live show's pending entries belong under Today, not Coming up (MYK9-2971).
          ...(todayShowIds.has(showId) ? { tier: 'today' as const } : {}),
          text: `${counts.pending_review} ${
            counts.pending_review === 1 ? 'pending entry' : 'pending entries'
          }`,
          href: getEntryManagementHref({ showId, attention: 'pending', mode: 'review' }),
          choice: 'review-entries',
        });
      }
      return rows;
    }),
    ...showAttentionItems,
  ];

  const allTrials = useTrialStore(s => s.trials);
  const allTrialClasses = useTrialStore(s => s.trialClasses);
  const classCountsByShow = useMemo(
    () => new Map(today.map(s => [s.id, getTodayClassCounts(s.id, allTrials, allTrialClasses)])),
    [today, allTrials, allTrialClasses]
  );

  // Online-only live entry counts (MYK9-1311); a show with no answer shows no count.
  const allShowIds = useMemo(
    () => [...today, ...upcoming, ...draft, ...past].map(s => s.id),
    [today, upcoming, draft, past]
  );
  const entryCountsByShow = useShowEntryCounts(allShowIds);

  // The club still waiting on its first published show, from the server alone (MYK9-2199).
  const [searchParams] = useSearchParams();
  const firstShowClub = useFirstShowClub(userWithRoles?.scopes, searchParams.get('clubId'));

  // Clubs whose task board this person may use; the server drops any they cannot.
  const taskClubIds = useMemo(
    () =>
      [
        ...new Set([
          ...shows.map(show => show.clubId),
          ...(userWithRoles?.scopes ?? [])
            .filter(scope => scope.scopeType === ScopeType.CLUB)
            .map(scope => scope.scopeId),
        ]),
      ]
        .filter(Boolean)
        .sort(),
    [shows, userWithRoles?.scopes]
  );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Header */}
      <div className="px-5 pb-2 pt-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {greeting()}, {firstName ?? 'there'}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {showsLoading && shows.length === 0
              ? 'Loading shows...'
              : `Managing ${shows.length} ${shows.length === 1 ? 'show' : 'shows'}`}
          </p>
        </div>
      </div>

      {firstShowClub ? (
        <FirstShowCard clubId={firstShowClub.clubId} draftShowId={firstShowClub.draftShowId} />
      ) : null}

      {/* Attention strip */}
      <DashboardAttentionStrip
        items={attentionNeeded}
        upcoming={upcoming}
        countFailed={pendingEntriesError}
      />
      <YourEntriesTodayCard />

      {/* Phase-grouped show sections */}
      <div className="px-5 pb-2">
        {pinnedShowIds.length >= MAX_PINNED_SHOWS && openShows.length > MAX_PINNED_SHOWS && (
          <p className="mb-3 text-xs text-muted-foreground" id={PIN_LIMIT_NOTE_ID}>
            You have pinned two shows. Unpin one to pin another.
          </p>
        )}
        {showsLoading && shows.length === 0 && <MyShowsSectionSkeleton />}
        {!showsLoading &&
          today.length === 0 &&
          upcoming.length === 0 &&
          draft.length === 0 &&
          past.length === 0 && (
            <div className="py-12 text-center">
              <p className="text-sm text-muted-foreground">No shows yet.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Add your first show to get started.
              </p>
              <Button asChild className="mt-4 min-h-11">
                <Link to="/secretary/create-show/wizard">Add your first show</Link>
              </Button>
            </div>
          )}
        <MyShowsSection
          phase="today"
          title="Happening today"
          subtitle="Check-in is open. Tap to manage rings and results."
          shows={today}
          classCountsByShow={classCountsByShow}
          entryCountsByShow={entryCountsByShow}
          pinFor={pinFor}
        />
        <MyShowsSection
          phase="upcoming"
          title="Upcoming"
          subtitle="Shows that haven't started yet."
          shows={upcoming}
          defaultCollapsed
          entryCountsByShow={entryCountsByShow}
          pinFor={pinFor}
        />
        <MyShowsSection
          phase="draft"
          title="Draft — not yet published"
          subtitle="Complete setup before exhibitors can enter."
          shows={draft}
          defaultCollapsed
          entryCountsByShow={entryCountsByShow}
          pinFor={pinFor}
        />
        <MyShowsSection
          phase="past"
          title="Past shows"
          shows={past}
          defaultCollapsed
          entryCountsByShow={entryCountsByShow}
          pinFor={pinFor}
        />
      </div>

      {/* Every task, for every show; a show's Tasks and notes tool lists only its own. */}
      <div className="flex-1 border-t px-5 py-4">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Tasks
        </h2>
        <TasksTab shows={shows} clubIds={taskClubIds} />
      </div>
    </div>
  );
}
