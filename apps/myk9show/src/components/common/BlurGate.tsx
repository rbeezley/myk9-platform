import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PremiumButton } from './PremiumButton';
import { logger } from '@/services/LoggingService';

export interface BlurGateProps {
  locked: boolean;
  title: string;
  description: string;
  children: React.ReactNode;
  /** Optional tracking context for analytics (falls back to title) */
  trackingContext?: string;
  className?: string;
}

export function BlurGate({
  locked,
  title,
  description,
  children,
  trackingContext,
  className,
}: BlurGateProps) {
  const navigate = useNavigate();
  const location = useLocation();

  if (!locked) {
    return <>{children}</>;
  }

  const handleUpgrade = () => {
    logger.debug('Upgrade to Premium clicked', 'premium', {
      feature: trackingContext ?? title,
    });
    // Preserve the locked page (e.g. a dog's Career/Records secondary view)
    // so a return trip after upgrading can restore it. See
    // exhibitor-dog-management "User upgrades and returns".
    navigate('/pricing-page', {
      state: { from: `${location.pathname}${location.search}` },
    });
  };

  return (
    <div className={cn('relative overflow-hidden min-h-[240px]', className)}>
      {/* inert: the keyboard must not reach controls the pointer cannot (MYK9-3910). */}
      <div className="blur-[4px] pointer-events-none select-none" aria-hidden="true" inert>
        {children}
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-background/65 text-center px-6">
        <div className="bg-gradient-to-br from-yellow-400 to-amber-500 rounded-full p-5 shadow-lg">
          <Crown className="h-10 w-10 text-white" />
        </div>
        <div className="space-y-2 max-w-sm">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Premium Feature
          </p>
          <h3 className="text-lg font-semibold text-foreground">{title}</h3>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <PremiumButton
          variant="primary"
          icon={Crown}
          onClick={handleUpgrade}
          className="bg-gradient-to-r from-yellow-400 to-amber-500 hover:from-yellow-500 hover:to-amber-600 mt-2"
        >
          Upgrade to Premium
        </PremiumButton>
      </div>
    </div>
  );
}

export default BlurGate;
