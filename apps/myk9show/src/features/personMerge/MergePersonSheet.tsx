/**
 * "Merge with another person…" (MYK9-2560; preview MYK9-2884, merge MYK9-2885): pick the other
 * record, choose which record is kept, read in plain words what a merge would do, say why, and
 * merge. The Merge button works only while platform_settings.person_merge_enabled is on, which
 * stays off until undo and the late-write guard exist (plan, Phases).
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Ban, Loader2, Merge } from 'lucide-react';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@myk9/ui';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { PersonPicker } from '@/components/common/PersonPicker';
import { getUserFriendlyError } from '@/utils/errorMessages';
import { useMergePreview } from './useMergePreview';
import { mergePreviewSentences } from './mergePreviewSentences';
import type { MergePreview } from './personMergePreview';
import { useMergeSwitch, useRunMerge } from './useRunMerge';

export const MERGE_SWITCHED_OFF =
  'Merging is switched off until undo is ready. This preview changes nothing.';
export const REASON_MAX = 1000;

interface MergePersonSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  personId: string;
}

function PreviewBody({ preview }: { preview: MergePreview }) {
  const words = mergePreviewSentences(preview);
  return (
    <div className="space-y-4" data-testid="merge-preview">
      {preview.blocks.length > 0 && (
        <section aria-label="Why this merge can't run" className="space-y-2">
          {preview.blocks.map(block => (
            <div
              key={block.code}
              className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm"
            >
              <Ban className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
              <div>
                <p className="font-medium">{block.message}</p>
                {block.fix && <p className="text-muted-foreground">{block.fix}</p>}
              </div>
            </div>
          ))}
        </section>
      )}
      <section aria-label="What moves" className="space-y-2 text-sm">
        <p>{words.moves}</p>
        {words.signIn && <p>{words.signIn}</p>}
        {words.roles.map(sentence => (
          <p key={sentence}>{sentence}</p>
        ))}
        {words.fills.map(sentence => (
          <p key={sentence}>{sentence}</p>
        ))}
        {words.dedupes.map(sentence => (
          <p key={sentence} className="text-muted-foreground">
            {sentence}
          </p>
        ))}
      </section>
      {preview.warnings.length > 0 && (
        <section aria-label="Check before merging" className="space-y-2">
          {preview.warnings.map(warning => (
            <div
              key={warning.code}
              className="flex gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              <p>{warning.message}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

export function MergePersonSheet({ open, onOpenChange, personId }: MergePersonSheetProps) {
  const [otherId, setOtherId] = useState('');
  // The admin's choice of kept record; null follows the server's suggestion.
  const [chosenKeptId, setChosenKeptId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const navigate = useNavigate();
  const switchOn = useMergeSwitch().data === true;
  const runMerge = useRunMerge();

  const close = (next: boolean) => {
    if (!next) {
      setOtherId('');
      setChosenKeptId(null);
      setReason('');
      runMerge.reset();
    }
    onOpenChange(next);
  };

  // Asked first in page order; its answer carries the suggested kept record (the most
  // recently used sign-in). When that is the other record, the pair is asked again swapped.
  const first = useMergePreview(otherId ? personId : null, otherId || null);
  const suggested = first.data?.suggestedKeptId ?? null;
  const keptId = chosenKeptId ?? (suggested === otherId ? otherId : personId);
  const mergedId = keptId === personId ? otherId : personId;
  const preview = useMergePreview(otherId ? keptId : null, otherId ? mergedId : null);

  const data = preview.data;
  const records = new Map([data?.kept, data?.merged].flatMap(p => (p ? [[p.id, p] as const] : [])));
  const twoSignIns = Boolean(data?.kept?.hasSignIn && data?.merged?.hasSignIn);
  const canMerge =
    switchOn &&
    !!data?.kept &&
    !!data.merged &&
    data.blocks.length === 0 &&
    reason.trim().length > 0 &&
    !runMerge.isPending;

  const merge = () => {
    if (!canMerge || !data?.kept || !data.merged) return;
    runMerge.mutate(
      { keptPersonId: data.kept.id, mergedPersonId: data.merged.id, reason: reason.trim() },
      {
        onSuccess: result => {
          const keptName = data.kept?.name || 'the kept record';
          const mergedId = data.merged?.id;
          // The result's way back (MYK9-2886): the merged record's page, with Undo open.
          const action = mergedId
            ? {
                label: 'Undo merge',
                onClick: () => navigate(`/people/${mergedId}`, { state: { undoMerge: true } }),
              }
            : undefined;
          if (result.emailFailed.length > 0) {
            toast.warning(
              `Merged into ${keptName}. The notice did not reach ${result.emailFailed.join(', ')}.`,
              { action }
            );
          } else {
            toast.success(`Merged into ${keptName}. Both addresses were told.`, { action });
          }
          close(false);
          if (result.keptPersonId !== personId) navigate(`/people/${result.keptPersonId}`);
        },
      }
    );
  };

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetContent size="lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-3">
            <Merge className="h-6 w-6" aria-hidden />
            Merge with another person
          </SheetTitle>
          <SheetDescription>
            Fold two records for the same person into one. Their dogs, entries and roles end up on
            the record you keep.
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <div className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="merge-other-person">The other record</Label>
              <PersonPicker
                id="merge-other-person"
                value={otherId}
                onChange={id => {
                  setOtherId(id);
                  setChosenKeptId(null);
                  // A reason names one pair; a new pair needs its own.
                  setReason('');
                }}
                placeholder="Search by name or email"
                excludeId={personId}
                noun="record"
              />
            </div>

            {otherId && data?.kept && data.merged && (
              <div className="space-y-2">
                <Label>Which record is kept?</Label>
                <RadioGroup
                  value={keptId}
                  onValueChange={id => {
                    setChosenKeptId(id);
                    setReason('');
                  }}
                >
                  {[personId, otherId].map(id => (
                    <label key={id} className="flex items-center gap-2 text-sm">
                      <RadioGroupItem value={id} aria-label={records.get(id)?.name || 'Unnamed'} />
                      <span>
                        {records.get(id)?.name || 'Unnamed'}
                        {records.get(id)?.email && (
                          <span className="text-muted-foreground"> · {records.get(id)?.email}</span>
                        )}
                        {id === suggested && (
                          <span className="text-muted-foreground"> (signed in most recently)</span>
                        )}
                      </span>
                    </label>
                  ))}
                </RadioGroup>
              </div>
            )}

            {otherId && preview.isLoading && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Reading what would move…
              </p>
            )}
            {otherId && preview.isError && (
              <p role="alert" className="text-sm text-destructive">
                {getUserFriendlyError(preview.error, "Couldn't read the merge preview.")}
              </p>
            )}
            {data && <PreviewBody preview={data} />}

            {switchOn && data?.kept && data.merged && data.blocks.length === 0 && (
              <div className="space-y-2">
                <Label htmlFor="merge-reason">Why are you merging these records?</Label>
                <Textarea
                  id="merge-reason"
                  value={reason}
                  maxLength={REASON_MAX}
                  onChange={event => setReason(event.target.value)}
                  placeholder={
                    twoSignIns
                      ? 'Where they asked, for example: support ticket from 3 March'
                      : 'For example: typed in twice by the secretary'
                  }
                />
                {twoSignIns && (
                  <p className="text-sm text-muted-foreground">
                    Both records sign in. Merge only when the person asked, and say where.
                  </p>
                )}
              </div>
            )}
            {runMerge.isError && (
              <p role="alert" className="text-sm text-destructive">
                {getUserFriendlyError(
                  runMerge.error,
                  'The merge did not run. Nothing was changed.'
                )}
              </p>
            )}
          </div>
        </SheetBody>
        <SheetFooter>
          {!switchOn && (
            <p className="mr-auto text-sm text-muted-foreground">{MERGE_SWITCHED_OFF}</p>
          )}
          <Button variant="outline" onClick={() => close(false)}>
            Close
          </Button>
          <Button
            disabled={!canMerge}
            title={switchOn ? undefined : MERGE_SWITCHED_OFF}
            onClick={merge}
          >
            {runMerge.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Merge
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
