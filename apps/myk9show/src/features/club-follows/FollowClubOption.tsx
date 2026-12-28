import React from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { WizardFollowClub } from './useWizardFollowClub';

/**
 * MYK9-3111: the visible, pre-ticked box on the payment step. One email when the club opens entries
 * for a show, and every email carries a link to stop.
 */
export const FollowClubOption: React.FC<{
  follow: WizardFollowClub;
  clubName?: string | undefined;
}> = ({ follow, clubName }) => {
  if (!follow.visible) return null;
  const club = clubName?.trim() || 'this club';
  return (
    <div className="flex items-start gap-2" data-testid="follow-club-option">
      <Checkbox
        id="follow-club-option"
        checked={follow.checked}
        onCheckedChange={value => follow.setChecked(value === true)}
        className="mt-1"
      />
      <Label
        htmlFor="follow-club-option"
        className="cursor-pointer text-base normal-case tracking-normal"
      >
        <span className="font-medium">Follow this club for new trials</span>
        <span className="block text-muted-foreground">
          We email you once when {club} opens entries for a show. Every email has a link to stop.
        </span>
      </Label>
    </div>
  );
};
