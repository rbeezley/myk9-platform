import React from 'react';
import { MapPin, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { RegistrationFix } from './ownerAddressPrerequisite';

/**
 * The fix offered under a blocked class card (MYK9-1010): add the missing
 * registration, or add the owner's address. The address fix is built by the
 * step (the address form for the exhibitor, the fill-blanks dialog for staff).
 */
export const RegistrationFixAction: React.FC<{
  fix: RegistrationFix | undefined;
  onAddRegistration?: (() => void) | undefined;
  ownerAddressAction?: React.ReactNode;
  /** MYK9-1963: the way on when the dog has no number yet; rides under the registration fix. */
  registrationHelp?: React.ReactNode;
}> = ({ fix, onAddRegistration, ownerAddressAction, registrationHelp }) => {
  if (fix === 'owner-address') return <>{ownerAddressAction ?? null}</>;
  if (!onAddRegistration) return null;
  return (
    <>
      <Button type="button" variant="outline" size="touch" onClick={onAddRegistration}>
        <Plus className="mr-2 h-4 w-4" />
        Add required registration
      </Button>
      {registrationHelp && (
        <div className="basis-full text-sm text-foreground">{registrationHelp}</div>
      )}
    </>
  );
};

/**
 * Opens the fix in place: the exhibitor's own address form, or for staff
 * `OwnerAddressFillDialog`, which fills only the missing parts through the
 * show-scoped RPC.
 */
export const OwnerAddressAction: React.FC<{
  isOwnAddress: boolean;
  /** Absent when this person cannot fill it: a co-owner of someone else's dog. */
  onEditOwner: (() => void) | undefined;
}> = ({ isOwnAddress, onEditOwner }) =>
  onEditOwner ? (
    <Button type="button" variant="outline" size="touch" onClick={onEditOwner}>
      <MapPin className="mr-2 h-4 w-4" aria-hidden="true" />
      {isOwnAddress ? 'Add your address' : "Add the owner's address"}
    </Button>
  ) : (
    <p className="text-sm text-foreground">Ask the dog's owner to add it to their account.</p>
  );
