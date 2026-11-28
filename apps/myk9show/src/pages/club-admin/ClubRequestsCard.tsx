/**
 * The requests card above the Club Members list (MYK9-2364): pending membership requests and
 * pending show secretary requests, each with its own count badge in its heading and the same
 * Approve / Deny buttons and RPCs as before. Renders nothing while there is nothing to act on.
 */
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { ClubShowAccessRequests } from './ClubShowAccessRequests';

type RequestsProps = React.ComponentProps<typeof ClubShowAccessRequests>;

interface ClubRequestsCardProps {
  membership: RequestsProps;
  secretary: RequestsProps;
}

export const ClubRequestsCard: React.FC<ClubRequestsCardProps> = ({ membership, secretary }) => {
  const hasContent = [membership, secretary].some(
    list => list.unavailable || list.requests.length > 0
  );
  if (!hasContent) return null;
  return (
    <Card className="border border-border rounded-2xl shadow-sm">
      <CardContent className="space-y-4 p-6">
        <ClubShowAccessRequests {...membership} />
        <ClubShowAccessRequests {...secretary} />
      </CardContent>
    </Card>
  );
};
