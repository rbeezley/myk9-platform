/**
 * The fee difference line in the Change class sheet (MYK9-2571): "You owe the club
 * $X" or "The club owes you $X" for the chosen class, from the server's quote
 * (`quote_class_change_fees`). Display only: the club settles it.
 *
 * Mounted only while the sheet is open, and every mount asks the server again
 * (no cache is kept or shown): a fee can change between two openings. Pending,
 * offline, failed or unquoted shows no line, never a stale or guessed amount.
 *
 * @module MyEntriesPage/modules/ChangeClassFeeLine
 */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { quoteClassChangeFees } from '@/services/database/entries/classChangeRequests';
import {
  classChangeFeeDifference,
  exhibitorFeeDifferenceText,
} from '@/features/show-map/classChangeFeeDifference';

export interface ChangeClassFeeLineProps {
  showId: string;
  entryId: string;
  /** Every class the entry could ask for, quoted in one call. */
  candidateClassIds: readonly string[];
  targetClassId: string;
  isOnline: boolean;
}

export const ChangeClassFeeLine: React.FC<ChangeClassFeeLineProps> = ({
  showId,
  entryId,
  candidateClassIds,
  targetClassId,
  isOnline,
}) => {
  const quote = useQuery({
    queryKey: queryKeys.classChangeFeeQuote(showId, entryId, candidateClassIds),
    queryFn: () => quoteClassChangeFees(entryId, candidateClassIds),
    enabled: isOnline && candidateClassIds.length > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const chosen =
    isOnline && targetClassId && quote.isSuccess && !quote.isFetching
      ? quote.data[targetClassId]
      : undefined;
  const text = chosen
    ? exhibitorFeeDifferenceText(classChangeFeeDifference(chosen.fromFee, chosen.toFee))
    : null;
  if (!text) return null;
  return (
    <p className="text-sm" data-testid="class-change-fee-difference">
      {text}
    </p>
  );
};
