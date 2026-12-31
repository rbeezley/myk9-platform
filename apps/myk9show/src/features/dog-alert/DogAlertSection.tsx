import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useHandlerClassInfo } from '@/components/shows/RegistrationWorkflow/useHandlerClassInfo';
import { useCanEditDog } from '@/hooks/queries/useCanEditDog';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useTrialStore } from '@/store/trialStore';
import type { ClassSelectionData } from '@/types/show-registration-types';
import { getDogDisplayName } from '@/types/dog-types';
import { dogsAskedForAlert } from './dogsAskedForAlert';

interface Props {
  classSelections: readonly ClassSelectionData[];
}

/**
 * MYK9-3828 (owner, 2026-12-30): asked, never required. One answer per dog, remembered, saved
 * through the offline-first dog update when the box is left.
 */
export function DogAlertSection({ classSelections }: Props) {
  const { dogs, updateDog } = useDogStoreCompat();
  const trials = useTrialStore(s => s.trials);
  const levels = useHandlerClassInfo();
  const asked = dogsAskedForAlert(classSelections, trials ?? [], levels);
  const rows = asked.flatMap(dogId => dogs.find(dog => dog.id === dogId) ?? []);
  if (rows.length === 0) return null;

  return (
    <section className="space-y-3 rounded-lg border border-border p-4">
      <div>
        <h4 className="font-medium">Dog alert (optional)</h4>
        <p className="text-sm text-muted-foreground">
          UKC asks Master and Elite handlers to say how the dog alerts. It prints on the entry form
          and the judge sees it.
        </p>
      </div>
      {rows.map(dog => (
        <DogAlertField
          key={dog.id}
          dogId={dog.id}
          dogName={getDogDisplayName(dog)}
          saved={dog.alertBehavior ?? ''}
          onSave={value => updateDog(dog.id, { alertBehavior: value })}
        />
      ))}
    </section>
  );
}

function DogAlertField({
  dogId,
  dogName,
  saved,
  onSave,
}: {
  dogId: string;
  dogName: string;
  saved: string;
  onSave: (value: string) => Promise<unknown>;
}) {
  const canEdit = useCanEditDog(dogId, false);
  // What is typed but not yet stored, with its save error. One value, so an error can never
  // outlive its draft. null until typed in, so a value arriving from sync still shows.
  const [edit, setEdit] = useState<{ text: string; failed: boolean } | null>(null);
  const id = `dog-alert-${dogId}`;

  const save = async () => {
    if (edit === null) return;
    const { text } = edit;
    // Only this text is settled: newer typing made during the save is left alone.
    const settle = (failed: boolean) =>
      setEdit(current => (current?.text === text ? (failed ? { text, failed } : null) : current));
    if (text.trim() === saved) return settle(false);
    try {
      settle((await onSave(text.trim())) === null);
    } catch {
      settle(true);
    }
  };

  return (
    <div className="space-y-1">
      <Label htmlFor={id}>How {dogName} alerts</Label>
      <Input
        id={id}
        value={edit?.text ?? saved}
        maxLength={200}
        disabled={!canEdit}
        placeholder="For example: sits and stares at the source"
        onChange={event => setEdit({ text: event.target.value, failed: false })}
        onBlur={() => void save()}
      />
      {!canEdit && (
        <p className="text-sm text-muted-foreground">
          You can&apos;t change this dog&apos;s details.
        </p>
      )}
      {edit?.failed && (
        <p role="alert" className="text-sm text-destructive">
          The alert was not saved. Your entry is not affected.
        </p>
      )}
    </div>
  );
}
