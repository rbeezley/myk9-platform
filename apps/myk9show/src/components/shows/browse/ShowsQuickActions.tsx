import {
  BarChart3,
  Calendar,
  Download,
  FileText,
  Plus,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PermissionGuard } from '@/components/rbac/PermissionGuard';
import type { Show } from '@/types/show-types';
import type { ShowAction } from '@/utils/show-actions';

const ICONS = { Plus, Users, Search, Download, Settings, BarChart3, Calendar, FileText };

/** The Shows page's header buttons for the current tab (Create show and the like). */
export function ShowsQuickActions({ actions }: { actions: ShowAction[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map(action => {
        const Icon = ICONS[action.icon as keyof typeof ICONS] || Plus;
        const button = (
          <Button
            key={action.id}
            variant={action.variant}
            size="default"
            onClick={() => action.onClick({} as Show)}
          >
            <Icon className="h-4 w-4 mr-2" />
            <span>{action.label}</span>
          </Button>
        );
        return action.permission ? (
          <PermissionGuard key={action.id} permission={action.permission} showFallback={false}>
            {button}
          </PermissionGuard>
        ) : (
          button
        );
      })}
    </div>
  );
}
