import { useContext } from 'react';
import { ServiceFeeLine } from '@/features/payments/ServiceFeeNote';
import { ServiceFeeLineContext } from './serviceFeeLineContext';

interface ServiceFeeLineSectionProps {
  /** Per-theme tuning from the hosting landing, like WithdrawalPolicySection. */
  className?: string;
}

/**
 * MYK9-2646: the one quiet service-fee line on a public landing, right after the fees and entry
 * facts. It names no percentage (the exact amount appears at checkout and on the receipt). One
 * component for all eight styles, like WithdrawalPolicySection, so the wording lives in one place.
 */
export function ServiceFeeLineSection({ className }: ServiceFeeLineSectionProps) {
  const allowed = useContext(ServiceFeeLineContext);
  if (!allowed) return null;
  return (
    <section data-testid="landing-service-fee" aria-label="Service fee" className={className}>
      <p style={{ color: 'currentColor', opacity: 0.8, fontSize: '0.9em' }}>
        <ServiceFeeLine />
      </p>
    </section>
  );
}
