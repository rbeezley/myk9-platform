import React from 'react';
import { Badge } from '@/components/ui/badge';
import { DOG_STATUS_BADGES } from './dogStatusBadges';

/**
 * A badge only for a status that is an exception (Retired, Deceased). An active dog is the normal
 * case, so it wears nothing; on the My Dogs list a badge on every row stopped meaning anything.
 */
export function hasStatusBadge(status: string | undefined): boolean {
  return Boolean(status && status !== 'active' && DOG_STATUS_BADGES[status]);
}

export const DogStatusBadge: React.FC<{ status: string | undefined }> = ({ status }) => {
  if (!status || !hasStatusBadge(status)) return null;
  const badge = DOG_STATUS_BADGES[status];
  if (!badge) return null;
  return (
    <Badge variant="secondary" className={badge.className}>
      {badge.label}
    </Badge>
  );
};
