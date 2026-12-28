import React, { useState } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isOwnAddressNeeded, missingAddressKeys } from '@/features/registration/ownAddressNeeded';
import { friendlyDbError } from '@/utils/friendlyDbError';
import { cn } from '@/lib/utils';

const FIELDS = {
  streetAddress: { label: 'Street address', autoComplete: 'street-address', span: 'col-span-6' },
  city: { label: 'City', autoComplete: 'address-level2', span: 'col-span-6 sm:col-span-2' },
  state: {
    label: 'State or province',
    autoComplete: 'address-level1',
    span: 'col-span-3 sm:col-span-2',
  },
  zipCode: {
    label: 'ZIP or postal code',
    autoComplete: 'postal-code',
    span: 'col-span-3 sm:col-span-2',
  },
} as const;

type FieldKey = keyof typeof FIELDS;

const WHY = "AKC prints the owner's address in the catalog.";

/**
 * MYK9-3676: the exhibitor adds the missing parts of their own address where
 * they are, inside the entry. Parts already on file are not asked again.
 */
const OwnAddressForm: React.FC<{ onSaved?: () => void }> = ({ onSaved }) => {
  const { profile, saveOwnAddressAsync, isSavingOwnAddress } = useExhibitorProfile();
  const { refetch } = useDogStoreCompat();
  const online = useIsOnline();
  const [values, setValues] = useState<Partial<Record<FieldKey, string>>>({});
  const [error, setError] = useState<string | null>(null);

  const person = profile?.person;
  if (!person) return null;
  const missing = missingAddressKeys(person);
  const complete = missing.every(key => values[key]?.trim());

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveOwnAddressAsync(
        Object.fromEntries(missing.map(key => [key, values[key]?.trim() ?? '']))
      );
      toast.success('Address saved');
      // The dog rows carry their owner, which the class step reads.
      refetch();
      onSaved?.();
    } catch (cause) {
      setError(friendlyDbError(cause, 'We could not save your address. Please try again.'));
    }
  };

  return (
    <form onSubmit={event => void save(event)} className="space-y-3">
      <div className="grid grid-cols-6 gap-3">
        {missing.map(key => (
          <div key={key} className={cn('space-y-1.5', FIELDS[key].span)}>
            <Label htmlFor={`own-address-${key}`}>{FIELDS[key].label}</Label>
            <Input
              id={`own-address-${key}`}
              autoComplete={FIELDS[key].autoComplete}
              value={values[key] ?? ''}
              onChange={event => setValues(prev => ({ ...prev, [key]: event.target.value }))}
            />
          </div>
        ))}
      </div>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {!online && (
        <p role="status" className="text-sm text-muted-foreground">
          Reconnect to save your address.
        </p>
      )}
      <Button
        type="submit"
        size="touch"
        className="w-full sm:w-auto"
        disabled={!online || !complete || isSavingOwnAddress}
      >
        Save address
      </Button>
    </form>
  );
};

/** On the Dogs step, so the address is in place before classes are picked. */
export const OwnAddressCard: React.FC<{
  selectedDogs: string[];
  workflowMode: string;
  registryId: string | null | undefined;
}> = ({ selectedDogs, workflowMode, registryId }) => {
  const { profile } = useExhibitorProfile();
  const { dogs } = useDogStoreCompat();
  if (!isOwnAddressNeeded({ workflowMode, registryId, profile, dogs, selectedDogs })) return null;
  return (
    <Card className="mb-4">
      <CardContent className="space-y-3 p-4">
        <div>
          <h3 className="text-base font-semibold">Your home address</h3>
          <p className="text-sm text-muted-foreground">{WHY}</p>
        </div>
        <OwnAddressForm />
      </CardContent>
    </Card>
  );
};

/** The same form from the class step, for an entry that got there without it. */
export const OwnAddressDialog: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => (
  <Dialog open={open} onOpenChange={next => !next && onClose()}>
    <DialogContent className="sm:max-w-[480px]">
      {open && (
        <>
          <DialogHeader>
            <DialogTitle>Your home address</DialogTitle>
            <DialogDescription>{WHY}</DialogDescription>
          </DialogHeader>
          <OwnAddressForm onSaved={onClose} />
        </>
      )}
    </DialogContent>
  </Dialog>
);
