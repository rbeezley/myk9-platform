import React from 'react';
import ThreeDotMenu from '@/components/ui/ThreeDotMenu';
import PastResultViewDialog from './PastResultViewDialog';
import PastResultEditDialog from './PastResultEditDialog';
import LogManualResultPanel from '@/components/panels/edit/LogManualResultPanel';
import StandardDialog from '@/components/common/StandardDialog';
import type { PastResult } from '@/types/results-types';
import { Eye, Edit, Trash2 } from 'lucide-react';
import {
  useUpdateManualResultMutation,
  useDeleteManualResultMutation,
} from '@/hooks/queries/useManualResultsDatabase';
import { useDogResultSources } from '@/hooks/useDogResultSources';
import { useAuthContext } from '@/hooks/useAuthContext';
import type { ManualResult } from '@/types/manual-result-types';
import { deriveResultReleaseDisplay } from '@/features/result-card';
import ResultRows, { type ResultRow } from './ResultRows';
import type { ResultFilter } from '../../Statistics/resultFilter';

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
  /** Narrows the list to one element or level, picked on the charts. */
  filter?: ResultFilter | null;
}

const PastResultsSection: React.FC<PastResultsSectionProps> = ({
  dogId,
  isPremium,
  addDialogOpen,
  setAddDialogOpen,
  filter,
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

  const updateMutation = useUpdateManualResultMutation();
  const deleteMutation = useDeleteManualResultMutation();

  // The same rows the charts count. Premium gates adding and editing, never reading.
  const { platform, manual, platformResults, judges } = useDogResultSources(dogId, {
    withJudges: true,
    refreshWhileOpen: false,
  });
  const { data: manualResults = [] } = manual;
  const { isError: resultsError, isLoading: resultsLoading, retry: retryResults } = platform;
  const { judgeByClass } = judges;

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
    }
    setEditDialogOpen(false);
    setSelectedResult(null);
    setSelectedManualId(null);
  };

  const platformRows: ResultRow[] = platformResults.map(result => {
    // MYK9-263/MYK9-2709: placement is withheld until the class is posted, and
    // a posted result reads "preliminary" until the judge initials: the same
    // rule My Shows enforces, reused here.
    const release = deriveResultReleaseDisplay({
      resultsReleasedAt: result.resultsReleasedAt,
      judgeSignedOffAt: result.judgeSignedOffAt,
      resultStatus: result.resultStatus,
      finalPlacement: result.finalPlacement,
    });
    return {
      key: `platform-${result.id}`,
      source: 'myK9Show',
      date: result.showDate,
      showName: result.showName,
      showHref: result.trialId
        ? `/shows/${result.showId}/trials/${result.trialId}/classes/${result.classId}`
        : `/shows/${result.showId}`,
      className: result.className,
      element: result.classElement,
      level: result.classLevel,
      judge: judgeByClass?.get(result.classId)?.name ?? '',
      status: result.resultStatus,
      placement: release.placement ?? null,
      preliminary: release.isPreliminary,
      seconds: result.searchTimeSeconds,
      faults: result.totalFaults,
      reason: result.disqualificationReason,
      points: null,
    };
  });

  const manualRows: ResultRow[] = manualResults.map(result => {
    const pastResult = manualToPastResult(result);
    return {
      key: `manual-${result.id}`,
      source: 'external',
      date: result.trial_date,
      showName: result.show_name,
      className: `${result.element} ${result.level}`,
      element: result.element,
      level: result.level,
      judge: result.judge ?? '',
      status: result.result_status,
      placement: result.placement ?? null,
      preliminary: false,
      seconds: result.search_time_seconds,
      faults: null,
      points: result.points_earned,
      actions: isPremium ? (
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
      ) : undefined,
    };
  });

  const rows = [...platformRows, ...manualRows]
    .filter(row => !filter || row[filter.kind] === filter.value)
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="myk9-section-content">
      {judges.status === 'unavailable' && (
        <div className="text-sm text-muted-foreground mb-3">
          Judge names could not be loaded.{' '}
          <button type="button" className="underline" onClick={() => void judges.refetch()}>
            Try again
          </button>
        </div>
      )}
      <ResultRows rows={rows} />
      {filter && rows.length === 0 && !resultsLoading && !resultsError && (
        <div className="text-center text-muted-foreground py-8">No {filter.value} results.</div>
      )}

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
          {/* MYK9-3390: adding uses the same form as the Titles tab's Log Result. */}
          {user?.id && (
            <LogManualResultPanel
              open={addDialogOpen}
              onClose={() => setAddDialogOpen(false)}
              dogId={dogId}
              ownerId={user.id}
            />
          )}
          <PastResultEditDialog
            open={editDialogOpen}
            onClose={() => {
              setEditDialogOpen(false);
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
