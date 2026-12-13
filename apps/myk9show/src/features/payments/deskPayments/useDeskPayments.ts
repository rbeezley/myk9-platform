import { useContext, useMemo, useSyncExternalStore } from 'react';
import { AuthContext } from '@/context/authContextObject';
import {
  listDeskPayments,
  subscribeDeskPayments,
  type DeskPaymentRecord,
} from './deskPaymentStore';

export interface FormDeskPayments {
  /** This account's payments for the form kept on this device, oldest first. */
  own: DeskPaymentRecord[];
  /** Another account's unsent payments for the form: counted, never shown in detail. */
  othersWaiting: number;
}

/** MYK9-2479: the payments kept on this device for one entry form, live across tabs. */
export function useFormDeskPayments(enrollmentId: string): FormDeskPayments {
  const userId = useSignedInUserId();
  const list = useSyncExternalStore(subscribeDeskPayments, listDeskPayments, listDeskPayments);
  return useMemo(() => {
    const forForm = enrollmentId ? list.filter(r => r.enrollmentId === enrollmentId) : [];
    return {
      own: forForm.filter(r => userId !== null && r.ownerId === userId),
      othersWaiting: forForm.filter(
        r => (userId === null || r.ownerId !== userId) && r.refusal === null
      ).length,
    };
  }, [list, enrollmentId, userId]);
}

/**
 * The signed-in account's auth id, or null. Read from the context without requiring it, so a
 * surface rendered outside the auth provider (a test, a standalone card) sees "no account".
 */
export function useSignedInUserId(): string | null {
  return useContext(AuthContext)?.user?.id ?? null;
}
