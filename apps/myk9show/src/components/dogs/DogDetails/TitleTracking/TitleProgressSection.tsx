import React, { useState } from 'react';
import { AlertCircle, Plus, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTitleProgress } from '@/hooks/useTitleProgress';
import SportTrails from './SportTrails';
import { hasSomething } from './titleTrails';
import LogManualResultPanel from '@/components/panels/edit/LogManualResultPanel';
import PendingReleaseNote from '../PendingReleaseNote';
import { Skeleton } from '@/components/common/SkeletonLoaders';

interface TitleProgressSectionProps {
  dogId: string;
  ownerId: string;
}

const TitleProgressSection: React.FC<TitleProgressSectionProps> = ({ dogId, ownerId }) => {
  const {
    progressBySport,
    templates,
    titles,
    unreleasedCount,
    uncountedCount,
    isLoading,
    isError,
    refetch,
  } = useTitleProgress(dogId);
  const [panelOpen, setPanelOpen] = useState(false);

  const header = (
    <div className="flex items-center justify-between mb-4">
      <h3 className="text-lg font-semibold">Title Progress</h3>
      <Button size="sm" variant="outline" onClick={() => setPanelOpen(true)}>
        <Plus className="h-4 w-4 mr-1" />
        Log Result
      </Button>
    </div>
  );

  if (isLoading) {
    return (
      <div className="mb-6">
        <div className="bg-background rounded-xl border p-6">
          {header}
          <div role="status" aria-label="Loading title progress" className="space-y-3 py-2">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-24 rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mb-6">
        <div className="bg-background rounded-xl border p-6">
          {header}
          <div
            role="alert"
            className="flex flex-col items-center justify-center py-12 text-center gap-2"
          >
            <AlertCircle className="h-8 w-8 text-destructive" />
            <p className="text-sm text-muted-foreground">
              We couldn&rsquo;t load title progress. Please try again.
            </p>
            <Button size="sm" variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          </div>
        </div>
        {/* The header's Log Result action stays usable while title data is
            unavailable — manual results don't depend on the failed query. */}
        <LogManualResultPanel
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          dogId={dogId}
          ownerId={ownerId}
        />
      </div>
    );
  }

  // Only sports the dog has something recorded in.
  const sports = templates.filter(template => progressBySport[template.id]?.some(hasSomething));

  const notCounted = (
    <>
      <PendingReleaseNote count={unreleasedCount} />
      {uncountedCount > 0 && (
        <p className="text-sm text-muted-foreground">
          {uncountedCount === 1 ? '1 qualifying run is' : `${uncountedCount} qualifying runs are`}{' '}
          not counted toward titles, because your account can&rsquo;t open the show&rsquo;s details.
          This happens while a show is unpublished.
        </p>
      )}
    </>
  );

  return (
    <>
      <div className="mb-6">
        <div className="bg-background rounded-xl border p-6">
          {header}

          {sports.length === 0 && unreleasedCount + uncountedCount > 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center gap-3">
              <Trophy className="w-10 h-10 opacity-40" />
              {notCounted}
            </div>
          ) : sports.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-3">
              <Trophy className="w-10 h-10 opacity-40" />
              <p className="text-sm text-center">
                No title progress yet. Use &ldquo;Log Result&rdquo; to record a qualifying run, or
                results from platform-managed trials will appear automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <p className="text-sm text-muted-foreground">
                myK9&rsquo;s count, from released results of shows run in myK9 and results added by
                hand. Runs not recorded here, or that your account cannot see, are not counted.
                Titles on record are listed under Achievements.
              </p>
              {notCounted}
              {sports.map(template => (
                <SportTrails
                  key={template.id}
                  template={template}
                  progress={progressBySport[template.id]!}
                  titles={titles}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <LogManualResultPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        dogId={dogId}
        ownerId={ownerId}
      />
    </>
  );
};

export default TitleProgressSection;
