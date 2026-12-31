import React from 'react';
import { Info } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { CrowdedLineNotice } from './types';

/**
 * MYK9-3891: this entry's own lines want more spots than are left. Each crowded line is named,
 * dog and class, and stays on screen until the selection changes: a wait-list request owes
 * nothing now, and a class with no wait list must be removed before Submit.
 */
export const OwnEntryCrowdingAlert: React.FC<{ notices: readonly CrowdedLineNotice[] }> = ({
  notices,
}) => {
  const blocked = notices.some(notice => notice.blocked);
  return (
    <Alert
      role={blocked ? 'alert' : 'status'}
      variant={blocked ? 'destructive' : 'default'}
      data-testid="own-entry-crowding"
    >
      <Info className="h-4 w-4" />
      <AlertDescription>
        <ul className="space-y-1">
          {notices.map(notice => (
            <li key={notice.lineKey}>{notice.text}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
};
