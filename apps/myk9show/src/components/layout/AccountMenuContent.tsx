import { StatusChange } from '@/components/common/StatusChange';
import { Link } from 'react-router-dom';
import {
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Code2,
  Info,
  LogOut,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import type { SignOutWarningContext } from '@/components/layout/signOutGuard';
import { resolveSignOutWarning } from '@/components/layout/signOutWarning';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useGlobalSyncStatus } from '@/hooks/useGlobalSyncStatus';
import { useTheme } from '@/hooks/useTheme';
import { resetAllMockData } from '@/utils/debugUtils';
import { clearDevelopmentCache } from '@/utils/clearDevelopmentCache';
import { UserRole } from '@/types/auth-types';
import { refreshApp } from '@/services/pwa/refreshApp';
import { formatRoleLabel } from '@/lib/roleLabel';
import { useHasUnseenWhatsNew } from '@/features/whats-new/useHasUnseenWhatsNew';
import { useMockShowTestAccess } from '@/features/mockShow/useMockShowTestAccess';

export interface DevActionRequest {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => void;
}

interface AccountMenuContentProps {
  /** Opens the About dialog owned by the shared account-menu host. */
  onAbout: () => void;
  /**
   * Opens the sign-out warning dialog owned by the host (MYK9-202). Hosted
   * like the About dialog so the closing menu can never stack above it.
   */
  onGuardedSignOut: (context: SignOutWarningContext) => void;
  /**
   * Asks the host to confirm a developer action before running it. The host
   * owns the dialog for the same reason as the sign-out warning: this content
   * unmounts the moment the menu closes.
   */
  onConfirmDevAction: (request: DevActionRequest) => void;
  align?: 'start' | 'center' | 'end';
}

function AccountMenuSeparator() {
  return <DropdownMenuSeparator className="bg-muted-foreground/40" />;
}

/** The account menu's dropdown body. */
export function AccountMenuContent({
  onAbout,
  onGuardedSignOut,
  onConfirmDevAction,
  align = 'end',
}: AccountMenuContentProps) {
  const { user, signOut, userWithRoles, getUserRoles, hasRole } = useAuthContext();
  const globalSync = useGlobalSyncStatus();
  const networkStatus = useNetworkStatus();
  const { theme, toggleTheme } = useTheme();
  // MYK9-2022: temporary, only for managers of a test club.
  const mockShowTest = useMockShowTestAccess();
  const hasUnseenNews = useHasUnseenWhatsNew();

  // MYK9-1291: the Developer group is a site-admin tool, never shown to other
  // roles. Its items are local-state resets that only make sense against a dev
  // build (Clear Cache no-ops outside DEV), so they stay dev-only; with none
  // left in production the whole group is omitted rather than shown empty.
  const isDevBuild = process.env.NODE_ENV === 'development';
  const showDeveloperMenu = hasRole(UserRole.SITE_ADMIN) && isDevBuild;

  const isOffline = !networkStatus.isOnline || globalSync.status === 'offline';
  const needsAttention =
    globalSync.status === 'error' ||
    globalSync.status === 'conflict' ||
    globalSync.refusedCount > 0;
  const isSaving = !isOffline && !needsAttention && globalSync.status === 'pending';
  const StatusIcon = isOffline
    ? WifiOff
    : needsAttention
      ? CircleAlert
      : isSaving
        ? RefreshCw
        : CircleCheck;
  const statusLabel = isOffline
    ? 'Offline. Changes saved on this device'
    : needsAttention
      ? 'Some changes need attention'
      : isSaving
        ? globalSync.queueSize > 0
          ? 'Changes saved on this device'
          : 'Checking for changes…'
        : 'All changes saved';

  const handleResetData = () =>
    onConfirmDevAction({
      title: 'Reset shared development data?',
      description: 'This preserves templates and UI preferences, then reloads the page.',
      confirmLabel: 'Reset data',
      run: resetAllMockData,
    });

  // MYK9-202: signing out destroys the session AND the persisted RBAC cache,
  // and sign-in needs the auth server — so a signed-out device at an offline
  // venue is locked out of a show fully replicated on its own disk. Warn at
  // the click; documentation is not a guard.
  // MYK9-2013: unsent work warns too, read from the device at the click.
  const handleSignOutClick = () => {
    void resolveSignOutWarning({ isOffline, roles: getUserRoles() }).then(warning => {
      if (warning) onGuardedSignOut(warning);
      else signOut();
    });
  };

  const handleClearCache = () =>
    onConfirmDevAction({
      title: 'Clear development cache and browser storage?',
      description: 'This will reload the page.',
      confirmLabel: 'Clear cache',
      run: () => void clearDevelopmentCache(),
    });

  return (
    <DropdownMenuContent align={align} className="w-64">
      {/* User Info */}
      <div className="px-3 py-2 border-b">
        <p className="text-sm font-medium">{user?.email}</p>
        {userWithRoles && (
          <div className="flex items-center gap-2 mt-1">
            <UserIcon className="h-3 w-3 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">
              {getUserRoles().map(formatRoleLabel).join(', ')}
            </span>
          </div>
        )}
      </div>

      {/* Status Section */}
      <div className="px-3 py-2 border-b">
        <span role="status" className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <StatusChange value={statusLabel}>
            <StatusIcon
              className={`h-3 w-3 ${isSaving ? 'text-blue-500' : needsAttention ? 'text-destructive' : isOffline ? '' : 'text-green-500'}`}
            />
            {statusLabel}
          </StatusChange>
        </span>
      </div>

      {/* Common menu items */}
      <DropdownMenuItem asChild>
        <Link to="/account" className="w-full flex items-center gap-2">
          <UserIcon className="h-4 w-4" />
          Account
        </Link>
      </DropdownMenuItem>
      {mockShowTest.hasAccess && (
        <DropdownMenuItem asChild>
          <Link to="/account/mock-show-test" className="w-full flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4" />
            Mock show test
          </Link>
        </DropdownMenuItem>
      )}
      <AccountMenuSeparator />

      {/* Light mode / Dark mode lives only here, at every width: the signed-in header has no
          theme icon (MYK9-2764). Help is the header's own button (MYK9-3561). */}
      <DropdownMenuItem
        onClick={toggleTheme}
        className="w-full flex items-center gap-2 cursor-pointer"
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        {theme === 'dark' ? 'Light mode' : 'Dark mode'}
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <Link to="/whats-new" className="w-full flex items-center gap-2">
          <Sparkles className="h-4 w-4" />
          <span className="flex-1">What&apos;s new</span>
          {hasUnseenNews && (
            <>
              <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
              <span className="sr-only">, new changes</span>
            </>
          )}
        </Link>
      </DropdownMenuItem>
      <AccountMenuSeparator />

      <DropdownMenuItem onClick={onAbout} className="cursor-pointer">
        <Info className="h-4 w-4 mr-2" />
        About
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={() => void refreshApp()}
        disabled={isOffline}
        className="cursor-pointer"
      >
        <RefreshCw className="h-4 w-4 mr-2" />
        {isOffline ? 'Restart the app (needs a connection)' : 'Restart the app'}
      </DropdownMenuItem>

      {/* Development Tools */}
      {showDeveloperMenu && (
        <>
          <AccountMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="cursor-pointer">
              <Code2 className="h-4 w-4" />
              Developer
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-48">
              <DropdownMenuItem onClick={handleResetData} className="cursor-pointer">
                <RefreshCw className="h-4 w-4" />
                Reset Data
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleClearCache} className="cursor-pointer">
                <RefreshCw className="h-4 w-4" />
                Clear Cache
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </>
      )}
      <AccountMenuSeparator />
      <DropdownMenuItem
        onClick={handleSignOutClick}
        className="focus:bg-destructive/10 focus:text-destructive"
      >
        <LogOut className="h-4 w-4 mr-2" />
        Sign out
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}
