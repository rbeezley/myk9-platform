import { useState } from 'react';
import { ChevronDown, User as UserIcon } from 'lucide-react';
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
import { UnseenDot } from '@/features/whats-new/UnseenDot';

/**
 * The one account menu, top right of the header at every width (MYK9-3561).
 *
 * The avatar resolves the same way everywhere: photo, else first-name initial, else email
 * initial, else a generic person. From md up the first name sits beside it.
 */
export function AccountMenu() {
  const { user, signOut, firstName } = useAuthContext();
  const { data: currentPerson } = useCurrentUserPerson(user?.id);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [signOutWarning, setSignOutWarning] = useState<SignOutWarningContext | null>(null);
  const [devAction, setDevAction] = useState<DevActionRequest | null>(null);

  const name = firstName?.trim() ?? '';
  const initial = (name || user?.email || '').charAt(0).toUpperCase();

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild nativeButton>
          <Button
            variant="ghost"
            title={name || undefined}
            className="relative flex min-h-11 min-w-[44px] items-center gap-1.5 rounded-lg px-[2px] py-2 text-foreground hover:bg-muted/50 md:min-w-11 md:px-2"
          >
            <span className="sr-only">{name ? `Account menu for ${name}` : 'Account menu'}</span>
            <Avatar
              aria-hidden="true"
              // Grows with text, capped so it stays inside a small phone's header.
              className="h-[min(1.75rem,40px)] w-[min(1.75rem,40px)] shrink-0 md:h-7 md:w-7"
            >
              {currentPerson?.profileImage && (
                <AvatarImage src={currentPerson.profileImage} alt="Profile photo" />
              )}
              <AvatarFallback className="bg-primary text-primary-foreground text-xs font-medium">
                {initial || <UserIcon className="h-4 w-4" />}
              </AvatarFallback>
            </Avatar>
            {name && (
              <span
                aria-hidden="true"
                className="hidden max-w-[6rem] truncate text-sm font-medium md:block xl:max-w-[10rem]"
              >
                {name}
              </span>
            )}
            <ChevronDown
              className="hidden h-3 w-3 text-muted-foreground min-[390px]:block"
              aria-hidden="true"
            />
            <UnseenDot />
          </Button>
        </DropdownMenuTrigger>
        <AccountMenuContent
          onAbout={() => setAboutOpen(true)}
          onGuardedSignOut={setSignOutWarning}
          onConfirmDevAction={setDevAction}
          align="end"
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
