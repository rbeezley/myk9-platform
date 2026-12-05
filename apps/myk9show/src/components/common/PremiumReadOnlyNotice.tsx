import { Crown } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PremiumButton } from './PremiumButton';
import { usePremiumIncluded } from '@/features/entitlement/usePremiumIncluded';
import { useEntitlement } from '@/features/entitlement/useEntitlement';
import { isPremiumIncludedKnownOff } from '@/features/entitlement/premiumIncluded';

/**
 * Downgraded users keep access to their existing records, but mutations remain
 * a Premium capability. Keep this explanation and upgrade path consistent
 * across the Health, Training, and Pedigree views.
 *
 * An upgrade path is a paid surface (MYK9-2598): it shows only while the
 * `premium_included` switch is known to be off, never while it is unknown, and
 * not until the account lookup has returned a result: a paid or granted
 * exhibitor must not see an upgrade offer behind a remembered "off", and an
 * offline device with nothing cached has no answer to act on.
 */
export function PremiumReadOnlyNotice() {
  const navigate = useNavigate();
  const location = useLocation();
  const { included } = usePremiumIncluded();
  const { accountAnswered } = useEntitlement();

  if (!accountAnswered || !isPremiumIncludedKnownOff(included)) return null;

  return (
    <div
      role="note"
      className="flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div>
        <h2 className="font-semibold">Records are read-only</h2>
        <p className="text-sm text-muted-foreground">
          Your existing records remain available to view, export, and delete. Upgrade to add or edit
          records.
        </p>
      </div>
      <PremiumButton
        variant="outline"
        size="md"
        icon={Crown}
        className="min-h-11 shrink-0"
        onClick={() =>
          navigate('/pricing-page', {
            state: { from: `${location.pathname}${location.search}` },
          })
        }
      >
        Upgrade to Premium
      </PremiumButton>
    </div>
  );
}
