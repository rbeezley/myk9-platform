import { AlertTriangle, CheckCircle2, Clock3, HelpCircle } from 'lucide-react';
import type { EmailDeliveryHistoryRow } from './readModel';

export function StatusIcon({ status }: { status: EmailDeliveryHistoryRow['status'] }) {
  const Icon =
    status === 'delivered'
      ? CheckCircle2
      : status === 'sent'
        ? Clock3
        : status === 'unavailable'
          ? HelpCircle
          : AlertTriangle;
  return <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />;
}
