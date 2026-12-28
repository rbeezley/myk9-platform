/**
 * PWA Install Banner
 *
 * Smart banner that appears at the top of the app when:
 * - App is not installed as PWA
 * - Browser supports PWA installation (Chrome/Edge) OR user is on iOS Safari
 *
 * Uses shadcn Dialog for iOS instructions modal.
 */

import { useLayoutEffect, useState } from 'react';
import { Download, X, Share } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { usePwaInstallTelemetry } from '@/features/pwa/usePwaInstallTelemetry';

const HEIGHT_VAR = '--pwa-install-height';

export function PWAInstallBanner() {
  const { isInstalled, canInstall, isIOSSafari, isDismissed, promptInstall, dismissInstallPrompt } =
    usePWAInstall();
  const { recordEvent } = usePwaInstallTelemetry();
  const [showIOSInstructions, setShowIOSInstructions] = useState(false);

  const shouldShow = !isInstalled && !isDismissed && (canInstall || isIOSSafari);

  // Publish the banner's measured height to the rest of the app shell. The fixed
  // AppHeader, the sidebar, and sticky bars read --pwa-install-height (part of
  // --pwa-banner-height) / --app-top-inset (index.css) so they stack BELOW this
  // banner. Measured, because the text wraps on narrow phones and enlarged text.
  // useLayoutEffect runs before paint, so the header never covers a frame.
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!node) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(HEIGHT_VAR, `${node.offsetHeight}px`);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(HEIGHT_VAR);
    };
  }, [node]);

  if (!shouldShow) return null;

  const handleInstall = async () => {
    if (canInstall) {
      const accepted = await promptInstall();
      recordEvent(accepted ? 'pwa_install_accepted' : 'pwa_install_dismissed');
    } else if (isIOSSafari) {
      // iOS gives no completion signal — "Add to Home Screen" happens entirely
      // inside Safari's share sheet. Intent is all we can record here; the
      // daily state snapshot is what confirms whether it actually stuck.
      recordEvent('pwa_ios_instructions_shown');
      setShowIOSInstructions(true);
    }
  };

  const handleDismiss = () => {
    recordEvent('pwa_install_dismissed');
    dismissInstallPrompt();
  };

  return (
    <>
      {/* Below dialogs, sheets and top-of-screen error bars (z-50), which must
          never be covered. The header does not overlap it: it starts below. */}
      <div
        ref={setNode}
        className="fixed top-[var(--practice-banner-height,0px)] left-0 right-0 z-40 bg-gradient-to-r from-primary to-primary/80 text-primary-foreground shadow-md animate-in slide-in-from-top duration-300"
      >
        {/* Spacing is in px, not rem, so enlarged text does not also widen it (MYK9-3344). */}
        <div className="mx-auto flex max-w-5xl items-center gap-[4px] py-[6px] pl-[12px] pr-[4px] sm:gap-[12px] sm:px-[24px]">
          {/* Wraps: on a narrow phone or large text the button drops under the words. */}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[12px] gap-y-[4px]">
            <div className="flex min-w-0 flex-1 basis-[min(11rem,100%)] items-center gap-[12px]">
              {isIOSSafari ? (
                <Share className="hidden h-5 w-5 shrink-0 sm:block" />
              ) : (
                <Download className="hidden h-5 w-5 shrink-0 sm:block" />
              )}
              <div className="flex min-w-0 flex-col gap-0.5 break-words">
                <span className="text-sm font-semibold">Install myK9Show</span>
                <span className="text-xs opacity-90">
                  {isIOSSafari
                    ? 'Use Ringside offline and get show alerts'
                    : 'One home-screen app for entries, Ringside, and alerts'}
                </span>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleInstall}
              className="h-auto min-h-[44px] shrink-0 font-semibold"
            >
              {isIOSSafari ? 'Show me' : 'Install'}
            </Button>
          </div>
          <button
            onClick={handleDismiss}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded opacity-80 transition-opacity hover:opacity-100"
            aria-label="Dismiss install banner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Spacer to push in-flow content below the fixed banner. Driven by the
          same var the header/sidebar read so the offsets can never drift. */}
      <div className="h-[var(--pwa-install-height,0px)]" />

      {/* iOS Safari Instructions Dialog */}
      <Dialog open={showIOSInstructions} onOpenChange={setShowIOSInstructions}>
        <DialogContent className="max-w-sm">
          <DialogHeader className="items-center text-center">
            <div className="mb-2 rounded-full bg-primary/10 p-3">
              <Download className="h-8 w-8 text-primary" />
            </div>
            <DialogTitle className="text-xl">Install myK9Show</DialogTitle>
          </DialogHeader>

          <p className="text-center text-sm text-muted-foreground">
            Add myK9Show to your home screen for Ringside access, offline show-day work, and
            notifications when your dogs are up.
          </p>

          <ol className="my-4 space-y-0 divide-y divide-border">
            {[
              {
                step: 1,
                text: (
                  <>
                    Tap the <strong>Share</strong> button{' '}
                    <Share className="inline h-4 w-4 align-text-bottom" /> at the bottom of Safari
                  </>
                ),
              },
              {
                step: 2,
                text: (
                  <>
                    Scroll down and tap <strong>&quot;Add to Home Screen&quot;</strong>
                  </>
                ),
              },
              {
                step: 3,
                text: (
                  <>
                    Tap <strong>&quot;Add&quot;</strong> in the top right corner
                  </>
                ),
              },
            ].map(({ step, text }) => (
              <li key={step} className="flex items-start gap-3 py-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {step}
                </span>
                <span className="pt-0.5 text-sm leading-relaxed">{text}</span>
              </li>
            ))}
          </ol>

          <p className="text-center text-xs italic text-muted-foreground">
            Then open myK9Show from your home screen before show day.
          </p>

          <Button className="mt-2 w-full" onClick={() => setShowIOSInstructions(false)}>
            Got it!
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
