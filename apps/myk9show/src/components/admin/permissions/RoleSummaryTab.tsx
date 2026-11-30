import React from 'react';
import { AlertTriangle, CheckCircle, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { NO_PERMISSIONS_NOTICE } from './permissionDisplay';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface RoleSummaryTabProps {
  totalPermissions: number;
  grantedCount: number;
  hasUnsavedChanges: boolean;
  /** Same count as the Overview's Members column; null when it could not be loaded. */
  memberCount: number | null;
  /** False while role editing is off: nobody can make or save changes, so say nothing about them. */
  showChanges: boolean;
}

export const RoleSummaryTab: React.FC<RoleSummaryTabProps> = ({
  totalPermissions,
  grantedCount,
  hasUnsavedChanges,
  memberCount,
  showChanges,
}) => (
  <div className={`grid grid-cols-1 gap-6 ${showChanges ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Permission Summary</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          <div className="flex justify-between">
            <span className="text-sm">Total Permissions:</span>
            <Badge variant="outline">{totalPermissions}</Badge>
          </div>
          <div className="flex justify-between">
            <span className="text-sm">Granted:</span>
            <Badge variant="outline">{grantedCount}</Badge>
          </div>
          {grantedCount > 0 ? (
            <div className="flex justify-between">
              <span className="text-sm">Coverage:</span>
              <Badge variant="outline">
                {totalPermissions > 0 ? Math.round((grantedCount / totalPermissions) * 100) : 0}%
              </Badge>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{NO_PERMISSIONS_NOTICE}</p>
          )}
        </div>
      </CardContent>
    </Card>

    {showChanges && (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Recent Changes</CardTitle>
        </CardHeader>
        <CardContent>
          {hasUnsavedChanges ? (
            <div className="text-center py-4">
              <AlertTriangle className="h-8 w-8 text-yellow-500 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">You have unsaved changes</p>
            </div>
          ) : (
            <div className="text-center py-4">
              <CheckCircle className="h-8 w-8 text-green-500 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">All changes saved</p>
            </div>
          )}
        </CardContent>
      </Card>
    )}

    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Role Usage</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm">Assigned Users:</span>
          <Badge variant="outline">{memberCount ?? '–'}</Badge>
        </div>
      </CardContent>
    </Card>
  </div>
);
