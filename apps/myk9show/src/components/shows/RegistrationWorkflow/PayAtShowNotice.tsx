import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Wallet } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { fetchFormDueCents, payAtShowText } from '@/features/registration/payAtShow';
import { PaymentStatus, type PaymentMethod } from '@/types/show-registration-types';

interface PayAtShowNoticeProps {
  /** The entry form the entry was filed on. */
  enrollmentId: string | undefined;
  paymentMethod: PaymentMethod | '' | undefined;
  paymentStatus: PaymentStatus;
  /** What this entry's created classes cost, in dollars. */
  totalFees: number;
  clubName: string | undefined;
}

/**
 * MYK9-3893: a check or cash entry's receipt says to bring the money, for every receipt style.
 * The amount is what the form still owes: a form already holding money asks for less, or nothing.
 */
export const PayAtShowNotice: React.FC<PayAtShowNoticeProps> = ({
  enrollmentId,
  paymentMethod,
  paymentStatus,
  totalFees,
  clubName,
}) => {
  const method = paymentMethod === 'check' || paymentMethod === 'cash' ? paymentMethod : null;
  const owesAtShow = method !== null && paymentStatus === PaymentStatus.PENDING && totalFees > 0;
  const {
    data: dueCents,
    isError,
    fetchStatus,
  } = useQuery({
    queryKey: ['entry-form-due-cents', enrollmentId],
    queryFn: () => fetchFormDueCents(enrollmentId!),
    enabled: owesAtShow && !!enrollmentId,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });

  if (!owesAtShow) return null;
  // No answer is coming: no form id, a failed read, or an offline device.
  const unreadable = !enrollmentId || isError || fetchStatus === 'paused';
  if (dueCents === undefined && !unreadable) return null;
  if (dueCents !== undefined && dueCents <= 0) return null;

  return (
    <Alert role="status" className="mb-6">
      <Wallet className="h-4 w-4" />
      <AlertDescription>
        <p className="font-medium">{payAtShowText(method, clubName, dueCents ?? null)}</p>
        {dueCents !== undefined && dueCents !== Math.round(totalFees * 100) && (
          <p>That is what your entry form still owes.</p>
        )}
      </AlertDescription>
    </Alert>
  );
};
