import React from 'react';
import { ClubPaymentsCard } from '@/features/payments/ClubPaymentsCard';
import { ClubFeeTransparencyNote } from '@/features/payments/ClubFeeTransparencyNote';
import { useIsThisClubsAdmin } from '@/features/payments/useCanOpenClubPayments';

/**
 * Payments tab (MYK9-1293): how this club receives entry fees. Shown to an admin of the club,
 * and to a site admin; it replaces the standalone /club-admin/payments page.
 */
export const ClubPaymentsTab: React.FC<{ clubId: string; clubName: string }> = ({
  clubId,
  clubName,
}) => {
  // MYK9-2542: a site admin who is not this club's admin is never addressed as the club.
  const isThisClubsAdmin = useIsThisClubsAdmin(clubId);
  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold text-foreground">{clubName} payments</h2>
      <p className="text-muted-foreground">
        {isThisClubsAdmin
          ? 'How your club receives entry fees from shows run on myK9Show.'
          : 'How this club receives entry fees from shows run on myK9Show.'}
      </p>
      <ClubPaymentsCard clubId={clubId} />
      {/* MYK9-229: the club admin's answer to "why is there a service fee?", with the
          club-keeps-100% fact first. It speaks to the club, so only the club's admins see it. */}
      {isThisClubsAdmin && <ClubFeeTransparencyNote />}
    </div>
  );
};
