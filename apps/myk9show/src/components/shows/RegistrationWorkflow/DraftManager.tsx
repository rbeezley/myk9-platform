import { Button } from '../../ui/button';
import { SavedDraft, DraftMetadata } from '../../../hooks/useDraftPersistence';
import { notifications } from '@/lib/notifications';

interface DraftManagerProps {
  loadDraft: (draftId: string) => SavedDraft | null;
  /** Start over: discards a saved entry so it stops prompting on every visit. */
  deleteDraft: (draftId: string) => void;
  availableDrafts: DraftMetadata[];
  onDraftLoaded?: (draft: SavedDraft) => boolean | void;
  showResume?: boolean;
  dogsReady?: boolean;
  loadError?: boolean;
  loadingDogs?: boolean;
  /** The signed-in person has not resolved yet, so no roster request is even in flight. */
  identityPending?: boolean;
  onRetryDogs?: () => void;
}

export function DraftManager({
  loadDraft,
  deleteDraft,
  availableDrafts,
  onDraftLoaded,
  showResume = false,
  dogsReady = true,
  loadError = false,
  loadingDogs = false,
  identityPending = false,
  onRetryDogs,
}: DraftManagerProps) {
  const resumableDrafts = showResume
    ? availableDrafts.filter(draft => (draft.selectedDogsCount ?? 0) > 0 && !draft.completed)
    : [];
  const latestEntryDraft = resumableDrafts[0];
  // Retrying is only meaningful once we know WHO to load dogs for. Without a
  // resolved person there is no roster request to retry, so the panel waits
  // instead of offering a button that would fire an identity-less read.
  const retryDogs = !identityPending && (loadError || (!dogsReady && !loadingDogs));

  const handleLoadDraft = (draftId: string) => {
    const draft = loadDraft(draftId);
    if (draft) {
      onDraftLoaded?.(draft);
      return;
    }
    // Same silent-failure shape on the way back in: a corrupt or evicted
    // payload returned null with no explanation.
    notifications.error(
      'We could not open that draft. It may have been cleared by this browser. Start the entry again.'
    );
  };

  // The save status lives in the pinned wizard header (DraftIndicator); this renders only the
  // resume prompt, so with no resumable draft it takes no space in the step.
  if (!latestEntryDraft) return null;

  return (
    <div className="mb-4 flex w-full flex-wrap items-center justify-end gap-3">
      {latestEntryDraft && (
        <section className="flex w-full flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold text-foreground">Continue your entry?</h3>
            <p className="text-sm text-muted-foreground">
              {loadError
                ? 'Your entry is saved here, but your dogs could not be loaded. Reconnect and try again.'
                : dogsReady
                  ? 'Your previous selection is saved on this device. Resume it or select a dog below to start a different entry.'
                  : loadingDogs
                    ? 'Your entry is saved here. Waiting for your dogs to load.'
                    : identityPending
                      ? 'Your entry is saved here. Waiting for your account to finish loading.'
                      : 'Your entry is saved here. Reconnect and try loading your dogs.'}{' '}
              Start over discards the saved entry.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <Button
              className="min-h-11 shrink-0"
              onClick={retryDogs ? onRetryDogs : () => handleLoadDraft(latestEntryDraft.id)}
              disabled={retryDogs ? !onRetryDogs : !dogsReady}
            >
              {retryDogs ? 'Try loading dogs again' : 'Resume entry'}
            </Button>
            {/* Every resumable draft goes, or the next older one would prompt. */}
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => resumableDrafts.forEach(draft => deleteDraft(draft.id))}
            >
              Start over
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
