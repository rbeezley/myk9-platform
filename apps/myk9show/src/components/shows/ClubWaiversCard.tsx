/**
 * ClubWaiversCard (MYK9-3064, part 3b-2)
 *
 * The show's "Require club waivers" setting and the club's waiver library, in the Edit show
 * panel's Venue, rules & features tab beside the other entry rules (Richard, 2026-12-15: picked in the
 * show's settings, written by Save Changes like the other switches, MYK9-3697). Off by default: a show with no picks
 * keeps only the registry's entry agreement. Hidden until every entry path enforces waivers.
 *
 * The library is the club's: a waiver written once is offered at every show of that club. Retire
 * replaces delete, so nothing anyone accepted ever disappears.
 */
import { useId, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useStagedCard } from '@/components/panels/edit/stagedCards';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { waiverStatusLine, type LibraryWaiver } from '@/features/waivers/clubWaiverLibrary';
import { ClubWaiverEditor } from './ClubWaiverEditor';
import { clubWaiverErrorText } from './clubWaiverErrorText';
import { useClubWaiverLibrary } from './useClubWaiverLibrary';

export const NO_WAIVER_TICKED_TEXT = 'Tick at least one waiver, or turn Require club waivers off.';

type Editing = { kind: 'new' } | { kind: 'edit'; waiverId: string } | null;

export function ClubWaiversCard({ showId }: { showId: string }) {
  const ids = useId();
  const library = useClubWaiverLibrary(showId);
  const { data, isError, refetch, isFetching } = library.query;
  const isOnline = useIsOnline();
  const [wantOn, setWantOn] = useState(false);
  const [showRetired, setShowRetired] = useState(false);
  const [editingState, setEditing] = useState<Editing>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  // MYK9-3697: the picks as ticked here, written by Save Changes. Null shows the saved ones.
  const [draft, setDraft] = useState<string[] | null>(null);
  const saved = data?.waivers.filter(w => w.requiredHere).map(w => w.waiverId) ?? [];
  const picked = draft ?? saved;
  const on = picked.length > 0 || wantOn;
  // Switched on with nothing ticked would save as off, so Save waits for a tick.
  const missingPick = wantOn && picked.length === 0;
  const dirty =
    !!data?.available &&
    (missingPick ||
      picked.length !== saved.length ||
      picked.some(waiverId => !saved.includes(waiverId)));
  const { cardRef } = useStagedCard({
    dirty,
    label: 'Club waivers',
    problem: missingPick ? NO_WAIVER_TICKED_TEXT : null,
    save: async () => {
      setPickError(null);
      try {
        await library.picks.mutateAsync(picked);
        setDraft(null);
      } catch (err) {
        setPickError(clubWaiverErrorText(err, "Couldn't save that change. Try again."));
        throw err;
      }
    },
  });

  if (!data) {
    if (!isError) return null;
    return (
      <Card>
        <CardHeader>
          <CardTitle>Club waivers</CardTitle>
          <CardDescription>
            Couldn't load this show's club waivers. Check your connection and try again.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (!data.available) return null;

  // An editor whose waiver is gone or retired since (another manager) closes rather than leaving
  // every Edit and Add disabled with nothing on screen to cancel.
  const editing =
    editingState?.kind === 'edit' && !isEditable(data.waivers, editingState.waiverId)
      ? null
      : editingState;
  const busy = !isOnline || library.picks.isPending;
  const canEdit = data.canEditLibrary && !!data.clubId;
  const retiredHidden = data.waivers.filter(waiver => waiver.retired && !waiver.requiredHere);
  const listed = data.waivers.filter(
    waiver => !waiver.retired || waiver.requiredHere || showRetired
  );

  const toggle = (checked: boolean) => {
    setWantOn(checked);
    // Back on after switching off brings the saved ticks back.
    setDraft(checked ? (draft?.length ? draft : null) : []);
  };

  const pick = (waiver: LibraryWaiver, checked: boolean) => {
    // Unticking the last waiver keeps the list open and says what is missing.
    setWantOn(true);
    setDraft(
      checked
        ? [...picked, waiver.waiverId]
        : picked.filter(waiverId => waiverId !== waiver.waiverId)
    );
  };

  // Read the library again BEFORE the editor opens: it starts from the latest text and version,
  // and its warning states live counts. The save still names that version, so a newer one saved
  // by someone else meanwhile is refused rather than overwritten.
  // A failed read, or a waiver retired meanwhile, opens nothing and says why.
  const openEditor = async (next: Editing) => {
    setOpening(true);
    const latest = await refetch().finally(() => setOpening(false));
    const fresh = latest.isError ? undefined : latest.data;
    if (!fresh?.available) {
      setPickError("Couldn't load the latest waivers. Check your connection and try again.");
      return;
    }
    if (!fresh.canEditLibrary) return; // Edit and Add disappear with the refreshed card.
    if (next?.kind === 'edit' && !isEditable(fresh.waivers, next.waiverId)) {
      setPickError('That waiver was retired, so it can no longer be edited.');
      return;
    }
    setPickError(null);
    setEditing(next);
  };

  return (
    <Card ref={cardRef}>
      <CardHeader>
        <CardTitle>Club waivers</CardTitle>
        <CardDescription>
          Exhibitors accept these at checkout, in addition to the registry's entry agreement. Leave
          this off if the entry agreement is enough.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!isOnline && (
          <p className="text-sm text-muted-foreground">Changing club waivers needs a connection.</p>
        )}
        <div className="flex items-center gap-3">
          <Switch id={`${ids}-require`} checked={on} disabled={busy} onCheckedChange={toggle} />
          <Label htmlFor={`${ids}-require`} className="flex min-h-11 items-center">
            Require club waivers
          </Label>
        </div>
        {on && (
          <div className="space-y-3">
            {listed.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {canEdit
                  ? 'Your club has no waivers yet. Add one below.'
                  : 'Your club has no waivers yet. A club admin can add them.'}
              </p>
            )}
            <ul className="space-y-2">
              {listed.map(waiver =>
                editing?.kind === 'edit' && editing.waiverId === waiver.waiverId && canEdit ? (
                  <li key={waiver.waiverId}>
                    <ClubWaiverEditor
                      clubId={data.clubId!}
                      waiver={waiver}
                      library={library}
                      disabled={!isOnline}
                      onDone={() => setEditing(null)}
                    />
                  </li>
                ) : (
                  <WaiverRow
                    key={waiver.waiverId}
                    waiver={waiver}
                    checked={picked.includes(waiver.waiverId)}
                    disabled={busy || (waiver.retired && !waiver.requiredHere)}
                    canEdit={canEdit && !waiver.retired && editing === null && isOnline && !opening}
                    onPick={checked => pick(waiver, checked)}
                    onEdit={() => void openEditor({ kind: 'edit', waiverId: waiver.waiverId })}
                  />
                )
              )}
            </ul>
            {picked.length === 0 && listed.length > 0 && (
              <p className="text-sm text-muted-foreground" role="status">
                {NO_WAIVER_TICKED_TEXT}
              </p>
            )}
            {editing?.kind === 'new' && canEdit ? (
              <ClubWaiverEditor
                clubId={data.clubId!}
                waiver={null}
                library={library}
                disabled={!isOnline}
                onDone={() => setEditing(null)}
              />
            ) : (
              canEdit && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={!isOnline || editing !== null || opening}
                  onClick={() => void openEditor({ kind: 'new' })}
                >
                  Add a waiver
                </Button>
              )
            )}
            {retiredHidden.length > 0 && (
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                {showRetired
                  ? `Showing ${retiredHidden.length} retired ${retiredHidden.length === 1 ? 'waiver' : 'waivers'}.`
                  : `${retiredHidden.length} retired ${retiredHidden.length === 1 ? 'waiver is' : 'waivers are'} hidden.`}
                <Button
                  type="button"
                  variant="link"
                  className="h-auto min-h-11 p-0"
                  onClick={() => setShowRetired(value => !value)}
                >
                  {showRetired ? 'Hide retired' : 'Show retired'}
                </Button>
              </p>
            )}
          </div>
        )}
        {pickError && (
          <p className="text-sm text-destructive" role="alert">
            {pickError}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function isEditable(waivers: readonly LibraryWaiver[], waiverId: string): boolean {
  const waiver = waivers.find(candidate => candidate.waiverId === waiverId);
  return !!waiver && !waiver.retired;
}

function WaiverRow({
  waiver,
  checked,
  disabled,
  canEdit,
  onPick,
  onEdit,
}: {
  waiver: LibraryWaiver;
  /** Ticked here, saved or not. */
  checked: boolean;
  disabled: boolean;
  canEdit: boolean;
  onPick: (checked: boolean) => void;
  onEdit: () => void;
}) {
  const ids = useId();
  return (
    <li className="flex items-start gap-3 rounded-lg border p-3">
      <Checkbox
        id={`${ids}-pick`}
        className="mt-1"
        checked={checked}
        disabled={disabled}
        aria-describedby={`${ids}-status`}
        onCheckedChange={checked => onPick(checked === true)}
      />
      <div className="min-w-0 flex-1">
        <Label htmlFor={`${ids}-pick`} className="font-medium">
          {waiver.title}{' '}
          <span className="font-normal text-muted-foreground">version {waiver.version}</span>
          {waiver.retired && <span className="font-normal text-muted-foreground"> (retired)</span>}
        </Label>
        <p id={`${ids}-status`} className="text-sm text-muted-foreground">
          {waiverStatusLine(waiver)}
        </p>
      </div>
      {canEdit && (
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          aria-label={`Edit ${waiver.title}`}
          onClick={onEdit}
        >
          Edit
        </Button>
      )}
    </li>
  );
}
