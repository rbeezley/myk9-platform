import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { auditService } from '@/services/AuditService';
import { AuditAction } from '@/types/audit-types';
import { logger } from '@/services/LoggingService';
import { LoadingEmptyState } from '@/components/common/EmptyState';
import { AlertCircle, Play } from 'lucide-react';
import { DashboardGreeting } from '@/components/ui/DashboardGreeting';
import {
  deriveJudgeDashboardStats,
  splitJudgeAssignments,
  type JudgeClass,
} from './judgeStatsUtils';
import { useJudgeAssignments } from '@/hooks/queries/useJudgeAssignments';
import { JudgeAssignmentSection } from './judge/JudgeAssignmentSection';
import { JudgeClassCard } from './judge/JudgeClassCard';
import { UnsentScoresBanner } from './judge/UnsentScoresBanner';
import { ShowSecretaryLine } from './judge/ShowSecretaryLine';
import { JudgeOfflineLine } from './judge/JudgeOfflineLine';
import { judgeSummaryLine } from './judge/judgeSummaryLine';
import { JudgeStatsReadNotice } from './judge/JudgeStatsReadNotice';

const SectionEmpty: React.FC<{ title: string; body: string }> = ({ title, body }) => (
  <div className="rounded-xl border border-dashed border-border bg-muted/30 px-5 py-6 text-center">
    <h3 className="text-sm font-semibold text-foreground">{title}</h3>
    <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">{body}</p>
  </div>
);

const JudgeDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user, firstName } = useAuthContext();
  const { assignments, isLoading, isFetching, isError, refetch } = useJudgeAssignments();

  // Live clock so the "next class in Xm" countdown stays current.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    auditService.log({
      action: AuditAction.READ,
      entityType: 'judge_dashboard',
      entityId: user?.id || 'unknown',
      metadata: { page: 'judge_dashboard', loadTime: new Date().toISOString() },
    });
  }, [user?.id]);

  const buckets = splitJudgeAssignments(assignments, now);
  const stats = deriveJudgeDashboardStats(buckets.today, now);
  const { nextClass, minutesUntilNext, ringsideShowId } = stats;
  // The class in progress leads; the rest keep schedule order.
  const todayClasses = [...buckets.today].sort(
    (a, b) => Number(b.status === 'in-progress') - Number(a.status === 'in-progress')
  );
  // A class finished today already sits under Today; Past is earlier show days only.
  const showNames = new Map(assignments.map(c => [c.showId, c.showName]));
  const todayIds = new Set(buckets.today.map(c => c.id));
  const pastClasses = buckets.completed.filter(c => !todayIds.has(c.id));
  // A failed read says nothing about today (MYK9-3597). Classes that loaded earlier stay on
  // screen under a notice; with none, the error block stands alone.
  const loadFailed = isError && assignments.length === 0;
  // One secretary line per show with a class today; named only when there is more than one.
  const todayShows = [
    ...new Map(
      buckets.today.map(c => [c.showId, { id: c.showId, name: c.showName ?? 'Show' }])
    ).values(),
  ];

  const handleStartJudging = (judgeClass: JudgeClass) => {
    // Audit is fire-and-forget; never block the judge's path to the ring on it.
    void auditService
      .log({
        action: AuditAction.UPDATE,
        entityType: 'judge_class',
        entityId: judgeClass.id,
        metadata: { action: 'start_judging', classId: judgeClass.classId, judgeId: user?.id },
      })
      .catch(error => logger.error('Failed to log start of judging', 'pages', {}, error as Error));
    navigate(`/at-show/${judgeClass.showId}/class/${judgeClass.classId}`);
  };

  const handleViewResults = (judgeClass: JudgeClass) => {
    navigate(`/at-show/${judgeClass.showId}/class/${judgeClass.classId}`);
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Header: same shape as the secretary home (MYK9-2878). */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-4 pt-6">
        <div>
          <DashboardGreeting
            as="h1"
            firstName={firstName}
            className="text-2xl font-semibold tracking-tight"
          />
          {!isError && (
            <p className="mt-0.5 text-sm text-muted-foreground">
              {isLoading
                ? 'Loading your assignments…'
                : judgeSummaryLine(buckets.today.length, stats)}
            </p>
          )}
        </div>
        {/* INTENT: judge — "invisible technology". One tap from the landing page
            to the ring: this deep-links into ringside for today's active show. */}
        {ringsideShowId && (
          <Button size="touch" onClick={() => navigate(`/at-show/${ringsideShowId}`)}>
            <Play className="mr-2 h-4 w-4" />
            Open Ringside Scoring
          </Button>
        )}
      </div>

      <div className="px-5 pb-6">
        <UnsentScoresBanner showNames={showNames} />
        {isError && !loadFailed && (
          <div className="mb-4">
            <JudgeStatsReadNotice
              message="Couldn't refresh your assignments. Showing what loaded last."
              retrying={isFetching}
              onRetry={refetch}
            />
          </div>
        )}
        {loadFailed ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <AlertCircle className="mb-4 h-12 w-12 text-warning" />
            <h3 className="mb-2 text-lg font-semibold text-foreground">
              We couldn&apos;t load your assignments
            </h3>
            <p className="mb-6 max-w-sm text-muted-foreground">
              Check your connection and try again.
            </p>
            <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>
              {isFetching ? 'Trying again…' : 'Try again'}
            </Button>
          </div>
        ) : isLoading ? (
          <LoadingEmptyState message="Loading your assignments…" />
        ) : (
          <>
            <JudgeAssignmentSection
              phase="today"
              title="Today"
              subtitle="Your classes for today."
              count={buckets.today.length}
              unconfirmed={isError}
              empty={
                assignments.length === 0 ? (
                  <SectionEmpty
                    title="No Judging Assignments Yet"
                    body="When a club assigns you to judge a class, it will appear here automatically. No setup needed."
                  />
                ) : isError ? (
                  <SectionEmpty
                    title="Couldn't Check Today"
                    body="Nothing for today in what loaded last."
                  />
                ) : (
                  <SectionEmpty
                    title="No Classes Today"
                    body={
                      buckets.upcoming.length > 0
                        ? 'You have no classes scheduled for today. Your next assignment is under Upcoming.'
                        : 'You have no classes scheduled for today.'
                    }
                  />
                )
              }
            >
              {todayClasses.map(judgeClass => (
                <JudgeClassCard
                  key={judgeClass.id}
                  judgeClass={judgeClass}
                  isCurrent={judgeClass.status === 'in-progress'}
                  nextInMinutes={nextClass?.id === judgeClass.id ? minutesUntilNext : null}
                  onStartJudging={handleStartJudging}
                  onViewResults={handleViewResults}
                />
              ))}
              {todayShows.map(show => {
                const showClasses = buckets.today.filter(c => c.showId === show.id);
                const showName = todayShows.length > 1 ? show.name : undefined;
                return (
                  <React.Fragment key={show.id}>
                    <JudgeOfflineLine
                      showId={show.id}
                      showName={showName}
                      classCount={showClasses.length}
                      dogCount={
                        showClasses.every(c => c.entryCountsAvailable !== false)
                          ? showClasses.reduce((sum, c) => sum + c.totalEntries, 0)
                          : null
                      }
                    />
                    <ShowSecretaryLine showId={show.id} showName={showName} />
                  </React.Fragment>
                );
              })}
            </JudgeAssignmentSection>

            <JudgeAssignmentSection
              phase="upcoming"
              title="Upcoming"
              subtitle="Classes on later show days."
              count={buckets.upcoming.length}
              unconfirmed={isError}
              defaultCollapsed
              empty={
                <SectionEmpty
                  title="No Upcoming Classes"
                  body="Your upcoming judging assignments will appear here when scheduled."
                />
              }
            >
              {buckets.upcoming.map(judgeClass => (
                <JudgeClassCard key={judgeClass.id} judgeClass={judgeClass} showDate />
              ))}
            </JudgeAssignmentSection>

            <JudgeAssignmentSection
              phase="past"
              title="Past"
              count={pastClasses.length}
              unconfirmed={isError}
              defaultCollapsed
              empty={
                <SectionEmpty
                  title="No Past Classes"
                  body="Judging assignments from earlier show days will appear here."
                />
              }
            >
              {pastClasses.map(judgeClass => (
                // Past rows stay reachable but never offer "Start Judging": not-started gets
                // "Open class", in-progress keeps Continue, completed View Results.
                <JudgeClassCard
                  key={judgeClass.id}
                  judgeClass={judgeClass}
                  showDate
                  isPast
                  onStartJudging={handleStartJudging}
                  onViewResults={handleViewResults}
                />
              ))}
            </JudgeAssignmentSection>
          </>
        )}
      </div>
    </div>
  );
};

export default JudgeDashboard;
