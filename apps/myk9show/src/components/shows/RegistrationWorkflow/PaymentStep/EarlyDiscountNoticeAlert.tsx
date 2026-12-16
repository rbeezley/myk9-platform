import React from 'react';
import { Info } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  earlyDiscountNotice,
  type EarlyDiscountNoticeInput,
} from '@/features/_shared/earlyDiscountNotice';

/**
 * MYK9-3101: when the early-entry price ends and what it becomes. The same rule as the price,
 * so the line never disagrees with the total.
 */
export const EarlyDiscountNoticeAlert: React.FC<{
  show: EarlyDiscountNoticeInput | undefined;
  timeZone: string;
  /** The show's zone is known: held until then, like every other fee statement. */
  zoneReady: boolean;
  /** A waitlist-only or random-draw entry takes no fee today, so there is no price to explain. */
  waitlistOnly: boolean;
  drawEntry: boolean;
}> = ({ show, timeZone, zoneReady, waitlistOnly, drawEntry }) => {
  const takesNoFee = waitlistOnly || drawEntry;
  const notice = zoneReady && !takesNoFee ? earlyDiscountNotice(show, timeZone) : null;
  if (!notice) return null;
  return (
    <Alert role="status">
      <Info className="h-4 w-4" />
      <AlertDescription>{notice}</AlertDescription>
    </Alert>
  );
};
