import { useContext } from 'react';
import { ServiceFeeLine } from '@/features/payments/ServiceFeeNote';
import { ServiceFeeLineContext } from './serviceFeeLineContext';

/**
 * MYK9-2646: the one quiet service-fee line on a public landing, printed inside each style's
 * particulars section right after the fee rows, so it sits in the fee block's own gutters and
 * spacing instead of a section of its own. It names no percentage (the exact amount appears at
 * checkout and on the receipt). One component for all eight styles, so the wording lives in one
 * place; it inherits the host's colour and fonts.
 */
export function ServiceFeeLineInline() {
  const allowed = useContext(ServiceFeeLineContext);
  if (!allowed) return null;
  return (
    <p
      data-testid="landing-service-fee"
      style={{ marginTop: '1.25em', fontSize: '0.9em', opacity: 0.8, color: 'currentColor' }}
    >
      <ServiceFeeLine />
    </p>
  );
}
