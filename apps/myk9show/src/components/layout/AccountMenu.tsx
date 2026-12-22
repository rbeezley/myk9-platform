import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AboutDialog } from '@/components/common/AboutDialog';
import { AccountMenuContent, type DevActionRequest } from '@/components/layout/AccountMenuContent';
import { ConfirmDialog } from '@/components/ui/alert-dialog';
import { SignOutWarningDialog } from '@/components/layout/SignOutWarningDialog';
import type { SignOutWarningContext } from '@/components/layout/signOutGuard';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useCurrentUserPerson } from '@/hooks/useProfileForm';
import { useHasUnseenWhatsNew } from '@/features/whats-new/useHasUnseenWhatsNew';
import { cn } from '@/lib/utils';

interface AccountMenuProps {
  variant: 'header' | 'sidebar';
  displayName?: string;
  roleLabel?: string;
  /** Desktop rail: the avatar with the first name under it. */
  rail?: boolean;
  className?: string;
}

/**
 * Shared account-menu trigger for the mobile header and desktop sidebar.
 * The menu body and About dialog remain identical in both placements.
 */
export function AccountMenu({
  variant,
  displayName,
  roleLabel,
  rail = false,
  className,
}: AccountMenuProps) {
  const { user, signOut } = useAuthContext();
  const { data: currentPerson } = useCurrentUserPerson(user?.id);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [signOutWarning, setSignOutWarning] = useState<SignOutWarningContext | null>(null);
  const [devAction, setDevAction] = useState<DevActionRequest | null>(null);

  const hasUnseenNews = useHasUnseenWhatsNew();

  const resolvedName = displayName?.trim() || 'Account';
  const fallback =
    resolvedName !== 'Account'
      ? resolvedName.charAt(0).toUpperCase()
      : user?.email?.charAt(0).toUpperCase() || 'U';
  const isSidebar = variant === 'sidebar';

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild nativeButton>
          <Button
            variant="ghost"
            className={cn(
              'relative text-primary hover:bg-primary/10 min-h-11 rounded-lg',
              isSidebar
                ? rail
                  ? 'flex h-auto w-full flex-col items-center gap-1 px-1 py-2'
                  : 'flex w-full justify-start gap-3 px-2 py-2 text-left hover:bg-muted/50'
                : 'flex min-w-[44px] items-center gap-1.5 px-[2px] py-2 hover:bg-muted/50 md:min-w-11 md:px-2',
              className
            )}
          >
            <span className="sr-only">{isSidebar ? 'Account menu for ' : 'Account menu'}</span>
            <Avatar
              aria-hidden="true"
              className={cn(
                'shrink-0',
                // Grows with text, capped so it stays inside a small phone's header.
                isSidebar ? 'h-8 w-8' : 'h-[min(1.75rem,40px)] w-[min(1.75rem,40px)] md:h-7 md:w-7'
              )}
            >
              {currentPerson?.profileImage && (
                <AvatarImage src={currentPerson.profileImage} alt="Profile photo" />
              )}
              <AvatarFallback className="bg-primary text-primary-foreground text-xs font-medium">
                {fallback}
              </AvatarFallback>
            </Avatar>

            {isSidebar && rail && (
              <span className="max-w-full whitespace-normal break-words text-xs font-medium leading-tight text-foreground">
                {resolvedName}
                {roleLabel && <span className="sr-only">{`, ${roleLabel}`}</span>}
              </span>
            )}

            {isSidebar && !rail && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {resolvedName}
                    {roleLabel && <span className="sr-only">,</span>}
                  </span>{' '}
                  {roleLabel && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {roleLabel}
                    </span>
                  )}
                </span>
                <ChevronDown
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </>
            )}

            {!isSidebar && (
              <ChevronDown
                className="hidden h-3 w-3 text-muted-foreground sm:block"
                aria-hidden="true"
              />
            )}
            {hasUnseenNews && (
              <>
                <span
                  aria-hidden="true"
                  data-testid="whats-new-dot"
                  className={cn(
                    'absolute top-1 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary',
                    isSidebar && !rail ? 'left-8' : 'right-1'
                  )}
                />
                <span className="sr-only">, new changes</span>
              </>
            )}
          </Button>
        </DropdownMenuTrigger>
        <AccountMenuContent
          onAbout={() => setAboutOpen(true)}
          onGuardedSignOut={setSignOutWarning}
          onConfirmDevAction={setDevAction}
          align={isSidebar ? 'start' : 'end'}
        />
      </DropdownMenu>
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      <ConfirmDialog
        open={devAction !== null}
        onOpenChange={open => !open && setDevAction(null)}
        title={devAction?.title ?? ''}
        description={devAction?.description}
        confirmLabel={devAction?.confirmLabel ?? 'Confirm'}
        destructive
        onConfirm={() => devAction?.run()}
      />
      <SignOutWarningDialog
        context={signOutWarning}
        onCancel={() => setSignOutWarning(null)}
        onConfirm={() => {
          setSignOutWarning(null);
          signOut();
        }}
      />
    </>
  );
}
