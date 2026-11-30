/**
 * Role Edit Page
 * Phase 3.2: Edit role permissions with visual permission grid
 * Created: December 2024
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { TabsContent } from '@/components/ui/tabs';
import { PrimaryTabs, type PrimaryTabDef } from '@/components/common/PrimaryTabs';
import { useUrlTab } from '@/hooks/useUrlTab';
import {
  ArrowLeft,
  Shield,
  Save,
  RotateCcw,
  AlertTriangle,
  Settings,
  TreePine,
  Grid3X3,
  ClipboardList,
} from 'lucide-react';
import { features } from '@/config/features';
import { logger } from '@/services/LoggingService';
import { rbacService } from '@/services/rbac/RBACService';
import { Role, Permission, RolePermission } from '@/types/rbac-types';
import { RolePermissionsEditor } from '@/components/admin/permissions/RolePermissionsEditor';
import { PermissionGrid } from '@/components/admin/permissions/PermissionGrid';
import {
  NO_PERMISSIONS_NOTICE,
  getPermissionAction,
  getPermissionDisplayName,
  getPermissionResource,
} from '@/components/admin/permissions/permissionDisplay';
import { RoleSummaryTab } from '@/components/admin/permissions/RoleSummaryTab';
import { getRoleDisplayName } from '@/components/admin/permissions/rolesOverview';
import { RoleActionsCard } from '@/components/admin/permissions/RoleActionsCard';
import { FormSkeleton } from '@/components/common/SkeletonLoaders';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const ROLE_TAB_IDS = ['editor', 'grid', 'inheritance', 'summary'] as const;

const roleTabDefs = (): PrimaryTabDef[] => [
  {
    id: 'editor',
    label: features.roleEditing ? 'Permission Editor' : 'Permissions',
    icon: Settings,
  },
  { id: 'grid', label: 'Permission Grid', icon: Grid3X3 },
  { id: 'inheritance', label: 'Inheritance', icon: TreePine },
  { id: 'summary', label: 'Summary', icon: ClipboardList },
];

const RoleEditPage: React.FC = () => {
  const { roleId } = useParams<{ roleId: string }>();
  const navigate = useNavigate();
  const [activeTab, setTab] = useUrlTab(ROLE_TAB_IDS, 'editor');

  const [role, setRole] = useState<Role | null>(null);
  const [memberCount, setMemberCount] = useState<number | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [rolePermissions, setRolePermissions] = useState<RolePermission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);

  const loadRoleData = useCallback(async () => {
    if (!roleId) return;

    try {
      setIsLoading(true);
      setError(null);

      // Load role details and permissions in parallel
      // Members come from the same query the Overview's Members column uses, so the two agree.
      const [roleData, allPermissions, rolePerms, allRoles] = await Promise.all([
        rbacService.getRole(roleId),
        rbacService.getAllPermissions(),
        rbacService.getRolePermissions(roleId),
        rbacService.getAllRoles().catch(failure => {
          // The member count falls back to a dash; a failed load must still leave a trace.
          logger.warn('Could not load role member counts', 'admin', { roleId }, failure as Error);
          return null;
        }),
      ]);

      setRole(roleData);
      setMemberCount(allRoles?.find(r => r.id === roleId)?.user_count ?? null);
      setPermissions(allPermissions);
      // Transform the data to match RolePermission format
      const transformedRolePerms: RolePermission[] = rolePerms.map((rp, index) => ({
        id: `${roleId}-${rp.permission_id}-${index}`,
        role_id: roleId,
        permission_id: rp.permission_id,
        created_at: new Date().toISOString(),
      }));
      setRolePermissions(transformedRolePerms);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load role data');
    } finally {
      setIsLoading(false);
    }
  }, [roleId]);

  useEffect(() => {
    if (roleId) {
      loadRoleData();
    }
  }, [roleId, loadRoleData]);

  // Read-only with nothing ticked: say where the access comes from instead of blank columns.
  const noPermissionsToShow = !features.roleEditing && rolePermissions.length === 0;

  const handlePermissionChange = (permissionId: string, granted: boolean) => {
    setHasUnsavedChanges(true);

    if (granted) {
      // Add permission if not already present
      if (!rolePermissions.find(rp => rp.permission_id === permissionId)) {
        const newRolePermission: RolePermission = {
          id: `temp-${Date.now()}`,
          role_id: roleId!,
          permission_id: permissionId,
          created_at: new Date().toISOString(),
        };
        setRolePermissions(prev => [...prev, newRolePermission]);
      }
    } else {
      // Remove permission
      setRolePermissions(prev => prev.filter(rp => rp.permission_id !== permissionId));
    }
  };

  const handleSaveChanges = async () => {
    if (!roleId || !role) return;

    try {
      setIsSaving(true);

      // The save takes codes and replaces the whole set in one transaction (MYK9-1409). An id
      // with no loaded permission is refused rather than dropped, which would remove it.
      const codeById = new Map(permissions.map(p => [p.id, p.code] as const));
      const codes = rolePermissions.map(rp => {
        const code = codeById.get(rp.permission_id);
        if (!code)
          throw new Error(
            'A permission on this role could not be loaded. Restart the app and try again.'
          );
        return code;
      });
      await rbacService.updateRole(roleId, { permissions: codes });

      // Reload data to get updated state
      await loadRoleData();
      setHasUnsavedChanges(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetChanges = async () => {
    await loadRoleData();
    setHasUnsavedChanges(false);
    setShowResetDialog(false);
  };

  if (isLoading) {
    return (
      <div className="container mx-auto p-6" role="status" aria-label="Loading role data">
        <FormSkeleton />
      </div>
    );
  }

  if (error && !role) {
    return (
      <div className="container mx-auto p-6">
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!role) {
    return (
      <div className="container mx-auto p-6">
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>Role not found.</AlertDescription>
        </Alert>
      </div>
    );
  }

  const grantedPermissionIds = rolePermissions.map(rp => rp.permission_id);
  const roleTitle = getRoleDisplayName(role);

  return (
    <div className="container mx-auto p-6 max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/admin/permissions/roles">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Roles
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
              <Shield className="h-8 w-8 shrink-0 text-primary" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{roleTitle}</span>
            </h1>
            <p className="text-muted-foreground mt-1">Permissions for the {roleTitle} role</p>
          </div>
        </div>
        {features.roleEditing && (
          <div className="flex items-center gap-2">
            {hasUnsavedChanges && (
              <Button
                variant="outline"
                onClick={() => setShowResetDialog(true)}
                disabled={isSaving}
              >
                <RotateCcw className="h-4 w-4 mr-2" />
                Reset
              </Button>
            )}
            <Button onClick={handleSaveChanges} disabled={!hasUnsavedChanges || isSaving}>
              {isSaving ? (
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              Save Changes
            </Button>
          </div>
        )}
      </div>

      {/* Unsaved changes warning */}
      {hasUnsavedChanges && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            You have unsaved changes. Don't forget to save your changes before leaving this page.
          </AlertDescription>
        </Alert>
      )}

      {/* Error display */}
      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Role Info */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5" />
            Role Information
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="text-sm font-medium text-muted-foreground">Role Name</label>
              <p className="font-mono text-sm bg-muted p-2 rounded mt-1">{role.name}</p>
            </div>
            <div>
              <label className="text-sm font-medium text-muted-foreground">Display Name</label>
              <p className="text-sm p-2 mt-1">{roleTitle}</p>
            </div>
            <div>
              <label className="text-sm font-medium text-muted-foreground">Type</label>
              <div className="mt-1">
                <Badge variant={role.is_system ? 'secondary' : 'default'}>
                  {role.is_system ? 'System Role' : 'Custom Role'}
                </Badge>
              </div>
            </div>
            {role.description && (
              <div className="md:col-span-3">
                <label className="text-sm font-medium text-muted-foreground">Description</label>
                <p className="text-sm p-2 mt-1">{role.description}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Role Actions */}
      {features.roleEditing && (
        <RoleActionsCard
          role={role}
          roleId={roleId!}
          onDeleted={() => navigate('/admin/permissions')}
        />
      )}

      {/* Permission Management Tabs */}
      <PrimaryTabs
        tabs={roleTabDefs()}
        value={activeTab}
        onValueChange={setTab}
        className="space-y-4"
      >
        <TabsContent value="editor" className="space-y-4">
          <RolePermissionsEditor
            role={role}
            permissions={permissions}
            grantedPermissionIds={grantedPermissionIds}
            onPermissionChange={handlePermissionChange}
            readOnly={!features.roleEditing}
          />
        </TabsContent>

        <TabsContent value="grid" className="space-y-4">
          {noPermissionsToShow ? (
            <p className="text-sm text-muted-foreground">{NO_PERMISSIONS_NOTICE}</p>
          ) : (
            <PermissionGrid
              roles={[role]}
              permissions={permissions}
              rolePermissions={rolePermissions}
              onPermissionChange={handlePermissionChange}
              readOnly={!features.roleEditing}
            />
          )}
        </TabsContent>

        <TabsContent value="inheritance" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TreePine className="h-5 w-5" />
                Permission Inheritance Analysis
              </CardTitle>
              <CardDescription>
                Understand how this role's permissions would be inherited by users
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <Alert>
                  <TreePine className="h-4 w-4" />
                  <AlertDescription>
                    This view shows how permissions from this role would appear to users. Manage
                    permissions (like "show:manage") automatically grant related CRUD permissions.
                  </AlertDescription>
                </Alert>

                {noPermissionsToShow ? (
                  <p className="text-sm text-muted-foreground">{NO_PERMISSIONS_NOTICE}</p>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <h4 className="font-medium">Direct Permissions</h4>
                      <div className="space-y-1 max-h-64 overflow-y-auto">
                        {grantedPermissionIds.map(permId => {
                          const permission = permissions.find(p => p.id === permId);
                          if (!permission) return null;
                          return (
                            <div
                              key={permId}
                              className="flex items-center gap-2 p-2 bg-blue-50 rounded"
                            >
                              <Shield className="h-3 w-3 text-blue-600" />
                              <span className="text-sm">
                                {getPermissionDisplayName(permission)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h4 className="font-medium">Implied Permissions</h4>
                      <div className="space-y-1 max-h-64 overflow-y-auto">
                        {grantedPermissionIds
                          .map(permId => permissions.find(p => p.id === permId))
                          .filter(p => p && getPermissionAction(p) === 'manage')
                          .map(permission => {
                            if (!permission) return null;
                            const baseActions = ['create', 'read', 'update', 'delete'];
                            return baseActions.map(action => (
                              <div
                                key={`${permission.id}-${action}`}
                                className="flex items-center gap-2 p-2 bg-gray-50 rounded"
                              >
                                <TreePine className="h-3 w-3 text-gray-600" />
                                <span className="text-sm">
                                  {getPermissionResource(permission)}:{action}
                                </span>
                                <Badge variant="outline" className="text-xs">
                                  implied
                                </Badge>
                              </div>
                            ));
                          })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="summary" className="space-y-4">
          <RoleSummaryTab
            totalPermissions={permissions.length}
            grantedCount={grantedPermissionIds.length}
            hasUnsavedChanges={hasUnsavedChanges}
            memberCount={memberCount}
            showChanges={features.roleEditing}
          />
        </TabsContent>
      </PrimaryTabs>

      {/* Reset Confirmation Dialog */}
      <AlertDialog open={showResetDialog} onOpenChange={setShowResetDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard Changes</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to discard all unsaved changes? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleResetChanges}>Discard Changes</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default RoleEditPage;
