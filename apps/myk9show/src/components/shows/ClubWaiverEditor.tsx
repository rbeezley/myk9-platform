/**
 * MYK9-3064 (part 3b-2): add a club waiver, or edit one, inside the Club waivers card. Saving an
 * edit never overwrites: the server adds the next version, and the warning says what that means
 * for the open shows and the entries that already have the current version on file (Richard's
 * safeguard 2). Edited in place in the card because the card already sits in the Edit show panel.
 */
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import { notifications } from '@/lib/notifications';
import { editWarningText, type LibraryWaiver } from '@/features/waivers/clubWaiverLibrary';
import { clubWaiverErrorText } from './clubWaiverErrorText';
import type { useClubWaiverLibrary } from './useClubWaiverLibrary';
import { useStagedCard } from '@/components/panels/edit/stagedCards';

type Library = ReturnType<typeof useClubWaiverLibrary>;

export const TITLE_MAX = 120;
export const BODY_MAX = 20000;

export function ClubWaiverEditor({
  clubId,
  waiver,
  library,
  disabled,
  onDone,
}: {
  clubId: string;
  /** The waiver being edited; null adds a new one. */
  waiver: LibraryWaiver | null;
  library: Library;
  disabled: boolean;
  onDone: () => void;
}) {
  const ids = useId();
  const [title, setTitle] = useState(waiver?.title ?? '');
  const [body, setBody] = useState(waiver?.body ?? '');
  // The version this text was opened from: the save names it, so another manager's newer version
  // is never overwritten unseen (the server refuses instead).
  const [baseVersionId] = useState(waiver?.versionId ?? null);
  const [confirmRetire, setConfirmRetire] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = disabled || library.save.isPending || library.retire.isPending;
  const unchanged = !!waiver && title.trim() === waiver.title && body.trim() === waiver.body;
  const ready = title.trim().length > 0 && body.trim().length > 0 && !unchanged;

  // The library is the club's, shared by every show, so a waiver is saved by its own button. A
  // half-written one holds Save Changes rather than being dropped by it (MYK9-3691).
  const finish = `Press ${waiver ? `Save as version ${waiver.version + 1}` : 'Add waiver'} or Cancel first.`;
  const { cardRef } = useStagedCard({
    dirty: title !== (waiver?.title ?? '') || body !== (waiver?.body ?? ''),
    label: 'Club waivers',
    problem: finish,
    save: async () => undefined,
  });

  const submit = () => {
    setError(null);
    library.save.mutate(
      { clubId, waiverId: waiver?.waiverId ?? null, baseVersionId, title, body },
      {
        onSuccess: saved => {
          notifications.success(
            waiver
              ? `Saved ${title.trim()} as version ${saved.version}.`
              : `Added ${title.trim()} to the club's waivers.`
          );
          onDone();
        },
        onError: err => setError(clubWaiverErrorText(err, "Couldn't save the waiver. Try again.")),
      }
    );
  };

  const retire = () => {
    if (!waiver) return;
    setError(null);
    library.retire.mutate(waiver.waiverId, {
      onSuccess: () => {
        notifications.success(`Retired ${waiver.title}.`);
        onDone();
      },
      onError: err => setError(clubWaiverErrorText(err, "Couldn't retire the waiver. Try again.")),
    });
  };

  return (
    <div
      ref={cardRef}
      className="space-y-3 rounded-lg border bg-muted/30 p-3"
      role="group"
      aria-label={waiver ? `Edit ${waiver.title}` : 'Add a waiver'}
    >
      <div className="space-y-1">
        <Label htmlFor={`${ids}-title`}>Name</Label>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={TITLE_MAX}
          disabled={busy}
          onChange={event => setTitle(event.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${ids}-body`}>Text exhibitors read</Label>
        <Textarea
          id={`${ids}-body`}
          value={body}
          rows={8}
          maxLength={BODY_MAX}
          disabled={busy}
          onChange={event => setBody(event.target.value)}
        />
      </div>
      {waiver && <p className="text-sm">{editWarningText(waiver)}</p>}
      {waiver && (
        <div className="space-y-2 border-t pt-3">
          <p className="text-sm text-muted-foreground">
            Retire: the waiver leaves the library for new shows. Shows that already require it keep
            requiring it until you untick it there, and every accepted copy stays on file.
          </p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={busy}
            onClick={() => setConfirmRetire(true)}
          >
            Retire this waiver
          </Button>
        </div>
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" className="min-h-11" onClick={onDone}>
          Cancel
        </Button>
        <Button type="button" className="min-h-11" disabled={busy || !ready} onClick={submit}>
          {waiver ? `Save as version ${waiver.version + 1}` : 'Add waiver'}
        </Button>
      </div>
      {waiver && (
        <ConfirmDialog
          open={confirmRetire}
          onOpenChange={setConfirmRetire}
          title={`Retire ${waiver.title}?`}
          description="It can't be picked for new shows after this, and it can't be brought back. Shows that require it now keep requiring it until you untick it there."
          confirmLabel="Retire waiver"
          destructive
          onConfirm={retire}
        />
      )}
    </div>
  );
}
