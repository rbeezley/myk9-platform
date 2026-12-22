import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import ShowSourceBadge from '../ShowSourceBadge';
import ThreeDotMenu from '@/components/ui/ThreeDotMenu';
import PastResultViewDialog from './PastResultViewDialog';
import PastResultEditDialog from './PastResultEditDialog';
import StandardDialog from '@/components/common/StandardDialog';
import { formatLongDate } from '@/lib/format/dates';
import type { PastResult } from '@/types/results-types';
import { Eye, Edit, Trash2 } from 'lucide-react';
import {
  useManualResultsQuery,
  useCreateManualResultMutation,
  useUpdateManualResultMutation,
  useDeleteManualResultMutation,
} from '@/hooks/queries/useManualResultsDatabase';
import { useExhibitorResults } from '@/hooks/queries/useExhibitorResults';
import { useAuthContext } from '@/hooks/useAuthContext';
import type { ManualResult } from '@/types/manual-result-types';
import { ResultBadge } from '@/components/common/ResultBadge';
import { deriveResultReleaseDisplay } from '@/features/result-card';

// Map ManualResult → PastResult for view/edit dialogs (bridge)
function manualToPastResult(mr: ManualResult): PastResult {
  return {
    id: mr.id,
    showName: mr.show_name,
    date: mr.trial_date,
    judge: mr.judge || '',
    className: `${mr.element} ${mr.level}${mr.section ? ` (${mr.section})` : ''}`,
    placement: mr.placement != null ? String(mr.placement) : '',
    notes: mr.notes ?? '',
    points: mr.points_earned,
    source: 'external',
  };
}

interface PastResultsSectionProps {
  dogId: string;
  isPremium: boolean;
  addDialogOpen: boolean;
  setAddDialogOpen: (open: boolean) => void;
}

const PastResultsSection: React.FC<PastResultsSectionProps> = ({
  dogId,
  isPremium,
  addDialogOpen,
  setAddDialogOpen,
}) => {
  const [viewDialogOpen, setViewDialogOpen] = React.useState(false);
  const [editDialogOpen, setEditDialogOpen] = React.useState(false);
  const [selectedResult, setSelectedResult] = React.useState<PastResult | null>(null);
  const [selectedManualId, setSelectedManualId] = React.useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);
  const [resultToDelete, setResultToDelete] = React.useState<{
    id: string;
    name: string;
  } | null>(null);

  const { user } = useAuthContext();

  // Manual/external results — premium only
  const { data: manualResults = [] } = useManualResultsQuery(isPremium ? dogId : '');
  const createMutation = useCreateManualResultMutation();
  const updateMutation = useUpdateManualResultMutation();
  const deleteMutation = useDeleteManualResultMutation();

  // Platform-scored results
  const {
    data: exhibitorResults = [],
    isError: resultsError,
    isLoading: resultsLoading,
    retry: retryResults,
  } = useExhibitorResults(dogId);
  const platformResults = useMemo(
    () => exhibitorResults.filter(r => r.dogId === dogId),
    [exhibitorResults, dogId]
  );

  const handleAdd = () => {
    setSelectedResult(null);
    setSelectedManualId(null);
    setEditDialogOpen(true);
  };

  const handleView = (result: PastResult) => {
    setSelectedResult(result);
    setViewDialogOpen(true);
  };

  const handleEdit = (result: PastResult, manualId: string) => {
    setSelectedResult(result);
    setSelectedManualId(manualId);
    setEditDialogOpen(true);
  };

  const handleSave = (updated: PastResult) => {
    if (!user?.id) return;

    if (selectedManualId) {
      updateMutation.mutate({
        id: selectedManualId,
        updates: {
          show_name: updated.showName,
          trial_date: updated.date,
          judge: updated.judge || null,
          notes: updated.notes || null,
          placement: updated.placement ? parseInt(updated.placement, 10) || null : null,
          points_earned: updated.points || 0,
        },
      });
    } else {
      createMutation.mutate({
        dog_id: dogId,
        owner_id: user.id,
        organization: '',
        sport_template_id: null,
        show_name: updated.showName,
        trial_date: updated.date,
        judge: updated.judge || null,
        location: null,
        element: 'General',
        level: 'Open',
        section: null,
        result_status: 'qualified',
        search_time_seconds: null,
        placement: updated.placement ? parseInt(updated.placement, 10) || null : null,
        points_earned: updated.points || 0,
        notes: updated.notes || null,
        source: 'manual',
      });
    }
    setEditDialogOpen(false);
    setSelectedResult(null);
    setSelectedManualId(null);
    setAddDialogOpen(false);
  };

  React.useEffect(() => {
    if (addDialogOpen) handleAdd();
  }, [addDialogOpen]);

  return (
    <div className="myk9-section-content">
      <div
        className="grid gap-4"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(14rem, 100%), 1fr))' }}
      >
        {/* Platform results (read-only) */}
        {platformResults.map(result => {
          // MYK9-263/MYK9-2709: placement is withheld until the class is
          // posted, and a posted result reads "preliminary" until the judge
          // initials: the same rule My Shows enforces, reused here.
          const release = deriveResultReleaseDisplay({
            resultsReleasedAt: result.resultsReleasedAt,
            judgeSignedOffAt: result.judgeSignedOffAt,
            resultStatus: result.resultStatus,
            finalPlacement: result.finalPlacement,
          });
          return (
            <div key={`platform-${result.id}`} className="myk9-record-card">
              <div className="myk9-record-header">
                <div className="flex items-center gap-2">
                  <ShowSourceBadge source="myK9Show" />
                  <Link
                    className="myk9-record-title hover:text-primary"
                    to={
                      result.trialId
                        ? `/shows/${result.showId}/trials/${result.trialId}/classes/${result.classId}`
                        : `/shows/${result.showId}`
                    }
                  >
                    {result.showName}
                  </Link>
                </div>
              </div>
              <div className="myk9-record-content">
                <div className="myk9-record-meta mb-2">Class: {result.className}</div>
                {result.resultStatus == null ? (
                  // MYK9-2766: the view withholds a scored result until its class is posted.
                  <div className="mb-2 text-sm text-muted-foreground">Results not posted yet</div>
                ) : (
                  <div className="flex gap-2 flex-wrap mb-2">
                    <ResultBadge resultStatus={result.resultStatus} />
                    {release.placement != null && (
                      <span className="px-2 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium">
                        #{release.placement}
                      </span>
                    )}
                    {release.isPreliminary && (
                      <span className="px-2 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium">
                        preliminary
                      </span>
                    )}
                  </div>
                )}
                <div className="myk9-record-meta">
                  {result.showDate ? formatLongDate(result.showDate) : 'Date unavailable'}
                </div>
              </div>
            </div>
          );
        })}

        {/* Manual results (editable) */}
        {manualResults.map(result => {
          const pastResult = manualToPastResult(result);
          return (
            <div key={`manual-${result.id}`} className="myk9-record-card">
              <div className="myk9-record-header">
                <div className="flex items-center gap-2">
                  <ShowSourceBadge source="external" />
                  <span className="myk9-record-title">{result.show_name}</span>
                </div>
                {isPremium && (
                  <ThreeDotMenu
                    items={[
                      {
                        label: 'View',
                        icon: <Eye className="w-4 h-4 mr-2" />,
                        onClick: () => handleView(pastResult),
                      },
                      {
                        label: 'Edit',
                        icon: <Edit className="w-4 h-4 mr-2" />,
                        onClick: () => handleEdit(pastResult, result.id),
                      },
                      {
                        label: 'Delete',
                        icon: <Trash2 className="w-4 h-4 mr-2" />,
                        onClick: () => {
                          setResultToDelete({ id: result.id, name: result.show_name });
                          setDeleteDialogOpen(true);
                        },
                        className: 'text-destructive',
                      },
                    ]}
                  />
                )}
              </div>
              <div className="myk9-record-content">
                <div className="myk9-record-meta mb-2">
                  {result.element} {result.level}
                  {result.judge ? ` \u2022 Judge: ${result.judge}` : ''}
                </div>
                <div className="flex gap-2 flex-wrap mb-2">
                  <ResultBadge resultStatus={result.result_status} />
                  {result.placement != null && (
                    <span className="px-2 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium">
                      #{result.placement}
                    </span>
                  )}
                  <span className="px-2 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium">
                    {result.points_earned} pts
                  </span>
                </div>
                <div className="myk9-record-meta">
                  {result.trial_date ? formatLongDate(result.trial_date) : ''}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {resultsError && (
        <div className="text-center text-muted-foreground py-8">
          Results could not be loaded right now.{' '}
          <button type="button" className="underline" onClick={() => void retryResults()}>
            Try again
          </button>
        </div>
      )}
      {resultsLoading && (
        <div className="text-center text-muted-foreground py-8">Loading results…</div>
      )}
      {!resultsError &&
        !resultsLoading &&
        platformResults.length === 0 &&
        manualResults.length === 0 && (
          <div className="text-center text-muted-foreground py-8">
            {isPremium
              ? 'No results yet. Add an external result or enter shows through the platform.'
              : 'No results yet. Results from shows run on myK9Show will appear here automatically.'}
          </div>
        )}

      <PastResultViewDialog
        open={viewDialogOpen}
        onClose={() => setViewDialogOpen(false)}
        result={selectedResult}
      />
      {isPremium && (
        <>
          <PastResultEditDialog
            open={editDialogOpen || addDialogOpen}
            onClose={() => {
              setEditDialogOpen(false);
              setAddDialogOpen(false);
              setSelectedResult(null);
              setSelectedManualId(null);
            }}
            onSave={handleSave}
            initialResult={selectedResult || undefined}
          />
          <StandardDialog
            open={deleteDialogOpen}
            title="Delete Past Result"
            description=""
            onClose={() => {
              setDeleteDialogOpen(false);
              setResultToDelete(null);
            }}
            onSave={() => {
              if (resultToDelete) {
                deleteMutation.mutate({ id: resultToDelete.id, dogId });
              }
              setDeleteDialogOpen(false);
              setResultToDelete(null);
            }}
            saveLabel="Delete"
            cancelLabel="Cancel"
            saveButtonProps={{ variant: 'destructive' }}
          >
            <div className="text-base text-foreground">
              {resultToDelete ? (
                <>
                  Are you sure you want to delete <b>&quot;{resultToDelete.name}&quot;</b>? This
                  action cannot be undone.
                </>
              ) : null}
            </div>
          </StandardDialog>
        </>
      )}
    </div>
  );
};

export default PastResultsSection;
