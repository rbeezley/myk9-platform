import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '@/hooks/useTheme';
import { useAuthContext } from '@/hooks/useAuthContext';
import { CircleHelp, ClipboardList, Menu, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CommandPalette } from '@/components/common/CommandPalette';
import { shortcutHint } from '@/components/common/shortcutKeyLabels';
import { KeyboardShortcutsOverlay } from '@/components/common/KeyboardShortcutsOverlay';
import { useKeyboardShortcuts, getShortcutDisplays } from '@/hooks/useKeyboardShortcuts';
import { APP_SHORTCUTS, buildAppShortcuts } from '@/components/layout/appShortcuts';
import { useCartItemCount, useCartStore } from '@/store/cartStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useActiveCartItemCount } from '@/hooks/queries/useActiveCartItemCount';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { AccountMenu } from '@/components/layout/AccountMenu';
import { AskQIcon } from '@/components/layout/AskQIcon';
import { AskQPanel } from '@/components/askq/AskQPanel';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { HeaderActions } from '@/components/layout/HeaderActions';
import { AddEntryShowPicker } from '@/features/actions/AddEntryShowPicker';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { usePageGuideUrl } from '@/features/admin-help/hooks/usePageGuideUrl';
import { useAppShellMobileNav } from './useAppShellMobileNav';
import { useIsGuestLanding } from './useIsGuestLanding';

const MOBILE_SIDEBAR_QUERY = '(max-width: 767px)';

const LAUNCHER_KEYS = APP_SHORTCUTS.find(shortcut => shortcut.id === 'command-palette')?.keys ?? '';

function useIsMobileSidebarViewport() {
  const [isMobileSidebarViewport, setIsMobileSidebarViewport] = useState(() =>
    typeof window === 'undefined' || !window.matchMedia
      ? false
      : window.matchMedia(MOBILE_SIDEBAR_QUERY).matches
  );

  useEffect(() => {
    if (!window.matchMedia) return;

    const mediaQuery = window.matchMedia(MOBILE_SIDEBAR_QUERY);
    const updateViewport = () => setIsMobileSidebarViewport(mediaQuery.matches);

    updateViewport();
    mediaQuery.addEventListener('change', updateViewport);
    return () => mediaQuery.removeEventListener('change', updateViewport);
  }, []);

  return isMobileSidebarViewport;
}

const AppHeader: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const updateSettings = useSettingsStore(state => state.updateSettings);
  const { user } = useAuthContext();
  const navigate = useNavigate();
  const location = useLocation();
  const pageHelpUrl = usePageGuideUrl();
  const { isMobileNavOpen, openMobileNav } = useAppShellMobileNav();
  const isMobileSidebarViewport = useIsMobileSidebarViewport();
  // The marketing landing renders its own editorial sticky header
  // (LandingHeader). Suppressing this global app bar on `/` for guests
  // avoids two stacked headers.
  const isGuestLanding = useIsGuestLanding();
  const isOnboardingRoute =
    location.pathname === '/onboarding' || location.pathname.startsWith('/onboarding/');
  // At-show ringside is a full-screen judge view on a phone (mirrors myK9Q's
  // standalone ringside). Suppress this global app bar so it doesn't eat
  // vertical space above the ringside page's own header.
  const isAtShow = location.pathname === '/at-show' || location.pathname.startsWith('/at-show/');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  // "⌘K" on a Mac, "Ctrl K" elsewhere (MYK9-2755).
  const launcherHint = useMemo(() => shortcutHint(LAUNCHER_KEYS), []);
  const [shortcutsOverlayOpen, setShortcutsOverlayOpen] = useState(false);
  const storeCartItemCount = useCartItemCount();
  const { toggle: toggleAskQ } = useAskQPanelStore();

  // exhibitor-ux-remediation (cart-integrity): the cart badge only reflected
  // whatever the in-memory store happened to hold, which stayed empty
  // everywhere except /cart itself (the only place that hydrated it) — so a
  // cart drafted in a prior session was invisible on every other page.
  //
  // The badge is now driven by a READ-ONLY count query that never writes the
  // shared cart store. An earlier version had the header call `loadActiveCart`
  // (a store write); even route-guarded, an in-flight unscoped load started on
  // an ordinary route could resolve after the registration wizard's
  // show-scoped `loadCart`/`createCart` and overwrite the show-specific cart,
  // sending later `addItem` calls to the wrong cart (Codex review PR #1217).
  // When the store genuinely owns the cart (on /cart and in the registration
  // wizard, where it's loaded and updates optimistically) we prefer its count;
  // everywhere else the read-only query supplies the badge.
  const { profile: exhibitorProfile } = useExhibitorProfile();
  const storeCartLoaded = useCartStore(state => state.cart != null);
  const queryCartItemCount = useActiveCartItemCount(exhibitorProfile?.id);
  const cartItemCount = storeCartLoaded ? storeCartItemCount : queryCartItemCount;

  const handleGuestThemeToggle = () => {
    // The boot script and OS-change listener read this device setting.
    // Keep it aligned with ThemeContext, as the account Appearance selector does.
    updateSettings({ theme: theme === 'dark' ? 'light' : 'dark' });
    toggleTheme();
  };

  // The one header trigger and Ctrl K open the launcher on this page's actions, with the cursor
  // in its search field (MYK9-2754, MYK9-2764).
  const openCommandPalette = useCallback(() => setCommandPaletteOpen(true), []);
  // Shared by the `?` keyboard shortcut and the palette footer's
  // "All shortcuts" button — closes the palette (if open) first so only one
  // dialog is ever shown at once.
  const openShortcutsOverlay = useCallback(() => {
    setCommandPaletteOpen(false);
    setShortcutsOverlayOpen(true);
  }, []);

  // Central keyboard shortcuts — independent of nav UI. Bound from the
  // canonical shortcut table (appShortcuts.ts) so the palette's badges and
  // the shortcuts overlay can never advertise a shortcut that isn't actually
  // registered here.
  const shortcuts = useMemo(
    () =>
      buildAppShortcuts(
        { openCommandPalette, openShortcutsOverlay, navigate },
        { isOnboardingRoute }
      ),
    [isOnboardingRoute, navigate, openCommandPalette, openShortcutsOverlay]
  );

  useKeyboardShortcuts(shortcuts);
  const shortcutDisplays = useMemo(() => getShortcutDisplays(shortcuts), [shortcuts]);

  if (isGuestLanding) return null;
  if (isAtShow) return null;

  return (
    <nav className="fixed top-[var(--pwa-banner-height,0px)] left-0 right-0 z-50 border-b bg-background text-foreground border-border h-[var(--app-header-height,3rem)] shadow-[var(--shadow-header)]">
      {/* MYK9-3344: below md the header's side spacing is in px, not rem, so enlarged text
          does not also widen padding and icon targets and push controls off a small phone. */}
      <div className="px-[4px] min-[400px]:px-[16px] sm:px-6 h-full">
        <div className="flex items-center justify-between h-full">
          {/* Left: Mobile navigation + logo */}
          <div className="flex flex-1 items-center gap-0 sm:gap-2 md:min-w-0 md:flex-none">
            {user &&
              !isOnboardingRoute &&
              openMobileNav &&
              isMobileSidebarViewport &&
              !isMobileNavOpen && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={openMobileNav}
                  className="md:hidden -ml-[4px] min-[400px]:-ml-[8px] min-h-11 min-w-[44px] rounded-lg px-[6px] py-2"
                  aria-label="Open navigation"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              )}
            {/* A size container below md, so the wordmark gives way to the mark when it cannot
                fit. rem in a container query follows the text size. The wrapper takes the spare
                width; the link stays as wide as the brand so blank space is not a tap target. */}
            <div
              className={`flex min-w-[28px] flex-1 [container-type:inline-size] md:flex-none md:[container-type:normal] ${
                cartItemCount > 0 ? 'max-[359px]:hidden' : ''
              }`}
            >
              <Link
                to="/"
                aria-label="myK9Show home"
                className="flex min-h-11 min-w-0 items-center gap-2"
              >
                <img
                  src="/brand-mark-28.png"
                  srcSet="/brand-mark-28.png 1x, /brand-mark-56.png 2x, /brand-mark-84.png 3x"
                  alt=""
                  aria-hidden="true"
                  width="28"
                  height="28"
                  className="block min-[360px]:hidden sm:block [@container(max-width:7.2rem)]:block h-[28px] w-[28px] shrink-0 object-contain md:h-7 md:w-7"
                />
                {/* From sm the mark sits beside the wordmark, so the pair needs more room. */}
                <span className="max-[359px]:hidden [@container(max-width:7.2rem)]:hidden sm:[@container(max-width:11.5rem)]:hidden truncate text-base sm:text-lg font-bold text-foreground tracking-tight">
                  myK9Show
                </span>
              </Link>
            </div>
          </div>

          {/* The one launcher trigger (MYK9-2764): centred search-field bar from md up, the
              Actions button beside the bell below it. */}
          {user && !isOnboardingRoute && (
            <div className="mr-[4px] flex min-w-0 items-center md:mr-0 md:flex-1 md:justify-center md:px-4">
              <HeaderActions
                onOpen={openCommandPalette}
                open={commandPaletteOpen}
                shortcutHint={launcherHint}
              />
            </div>
          )}

          {/* Tighten gaps on small phones so a populated cart still leaves room
              for the wordmark without shrinking the 44px controls. */}
          <div className="flex shrink-0 items-center gap-0 min-[400px]:gap-[4px] md:gap-2">
            {user ? (
              <>
                {/* Notifications */}
                {!isOnboardingRoute && <NotificationBell />}

                {/* Cart Icon */}
                {!isOnboardingRoute && cartItemCount > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => navigate('/cart')}
                    className="relative min-h-11 min-w-[44px] px-[6px] py-2 md:min-w-11 md:px-2"
                    aria-label="Entry in progress"
                  >
                    <ClipboardList className="h-4 w-4" />
                    <span className="absolute -top-0.5 -right-0.5 h-[min(1rem,20px)] w-[min(1rem,20px)] md:h-4 md:w-4 rounded-full bg-primary text-primary-foreground text-[10px] font-medium flex items-center justify-center">
                      {cartItemCount > 9 ? '9+' : cartItemCount}
                    </span>
                  </Button>
                )}

                {!isOnboardingRoute && pageHelpUrl && (
                  // The guide section for this page (MYK9-2396). A plain link, so it renders
                  // offline; the help site says it needs a connection. Phones use the account menu.
                  <Button
                    asChild
                    variant="ghost"
                    size="sm"
                    className="hidden md:flex min-h-11 min-w-11 rounded-lg p-2"
                  >
                    <a
                      href={pageHelpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Help for this page (opens the guide in a new tab)"
                      title="Help for this page"
                      data-testid="page-help-link"
                    >
                      <CircleHelp className="h-4 w-4" aria-hidden="true" />
                    </a>
                  </Button>
                )}
                {/* Help (AskQ), labelled so it does not read as feedback or chat (MYK9-2764).
                    From md up only; the account menu's "Ask for help" covers phone widths with
                    the same handler. Light/dark lives in the account menu at every width. */}
                {!isOnboardingRoute && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={toggleAskQ}
                    className="hidden md:flex min-h-11 gap-1.5 rounded-lg px-3"
                    title="Ask for help (AskQ)"
                  >
                    <AskQIcon className="h-4 w-4" aria-hidden="true" />
                    Help
                  </Button>
                )}

                {/* Account access lives in the sidebar on desktop. Routes
                    without a registered sidebar keep this trigger at every
                    width so Account and Sign out are never stranded. */}
                <AccountMenu variant="header" {...(openMobileNav && { className: 'md:hidden' })} />
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleGuestThemeToggle}
                  className="min-h-11 min-w-[44px] rounded-lg px-[6px] py-2 md:min-w-11 md:px-2"
                  aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                >
                  {theme === 'dark' ? (
                    <Moon className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  )}
                </Button>
                {/* size="touch", and via Button rather than a hand-rolled
                    <Link>. These measured 36px on 7 routes: `px-3 py-1.5`
                    around 14px text lands well under the 44px floor
                    docs/INTENT.md § 3 sets for every screen, and being outside
                    the Button variants meant no shared fix could ever reach
                    them (MYK9-277).

                    The old sign-in classes also carried both `text-primary`
                    and `text-foreground`; whichever won was down to stylesheet
                    order, not intent. `ghost` states it once. */}
                <Button asChild variant="ghost" size="touch">
                  <Link to="/sign-in">Sign In</Link>
                </Button>
                {/* MYK9-1857: "Create account" is wider than the old "Sign Up" and squeezed the
                    wordmark at phone widths (header-wordmark-fits). Phones reach account
                    creation from the Sign In page, which links to it. */}
                <Button asChild size="touch" className="hidden sm:inline-flex">
                  <Link to="/sign-up">Create account</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* The launcher: the header trigger and Ctrl K open it */}
      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        onShowShortcuts={openShortcutsOverlay}
      />

      {/* Keyboard Shortcuts Overlay */}
      <KeyboardShortcutsOverlay
        open={shortcutsOverlayOpen}
        onOpenChange={setShortcutsOverlayOpen}
        shortcuts={shortcutDisplays}
      />

      {/* Opened by Add Entry from the Actions menu or the palette */}
      {user && <AddEntryShowPicker />}

      <AskQPanel />
    </nav>
  );
};

export default AppHeader;
