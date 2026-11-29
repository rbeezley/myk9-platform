import { Component, Suspense, type ReactNode } from 'react';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { useNearViewport } from './useNearViewport';

// The form brings in the database client (about 220 KB), which must stay off the landing page's
// startup path (MYK9-2584): the page paints without it, and the full app's idle preload
// (RootRouter, MYK9-2140) fetches it later anyway. The form loads when its section is near the
// viewport, or at once when the address carries #get-started.
const ClubOnboarding = lazyWithRetry(() =>
  import('./ClubOnboarding').then(module => ({ default: module.ClubOnboarding }))
);

// INTENT: the #get-started target stays in the page, at a steady height, before the form
// arrives: the header's "Add your club" link, the hero link and sign-in returns all point at it
// (Home scrolls to it on load), and the page must not jump when the form swaps in.
function ClubOnboardingPlaceholder() {
  return <section className="l-onboard" id="get-started" style={{ minHeight: '40rem' }} />;
}

// A failed form download must not take the whole landing page down with it: before MYK9-2584
// the form shipped in the entry and could not fail on its own. The rest of the page stays, and
// the visitor gets a plain way to try again. Kept local so the landing entry pulls in nothing
// from the app's error boundary (logging, Sentry).
class FormLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="l-onboard" id="get-started" style={{ minHeight: '40rem' }}>
        <div className="l-onboard-card" role="alert">
          <p>The Add your club form did not load. Check your connection and try again.</p>
          <button
            type="button"
            className="l-btn l-btn-primary l-btn-lg inline-flex min-h-11 items-center"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </div>
      </section>
    );
  }
}

const startsAtForm = () => window.location.hash === '#get-started';

export function DeferredClubOnboarding() {
  const { ref, near } = useNearViewport<HTMLDivElement>('800px 0px');
  const show = near || startsAtForm();
  return (
    <div ref={ref}>
      {show ? (
        <FormLoadBoundary>
          <Suspense fallback={<ClubOnboardingPlaceholder />}>
            <ClubOnboarding />
          </Suspense>
        </FormLoadBoundary>
      ) : (
        <ClubOnboardingPlaceholder />
      )}
    </div>
  );
}
