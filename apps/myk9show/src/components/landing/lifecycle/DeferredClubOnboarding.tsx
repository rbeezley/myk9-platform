import { Suspense } from 'react';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { useNearViewport } from './useNearViewport';

// The form brings in the database client (about 220 KB), which a guest who only reads the page
// should never download (MYK9-2584). It loads when the section is near the viewport, or at once
// when the address carries #get-started.
const ClubOnboarding = lazyWithRetry(() =>
  import('./ClubOnboarding').then(module => ({ default: module.ClubOnboarding }))
);

// INTENT: the #get-started target stays in the page, at a steady height, before the form
// arrives: the header's "Add your club" link, the hero link and sign-in returns all point at it
// (Home scrolls to it on load), and the page must not jump when the form swaps in.
function ClubOnboardingPlaceholder() {
  return <section className="l-onboard" id="get-started" style={{ minHeight: '40rem' }} />;
}

const startsAtForm = () => window.location.hash === '#get-started';

export function DeferredClubOnboarding() {
  const { ref, near } = useNearViewport<HTMLDivElement>('800px 0px');
  const show = near || startsAtForm();
  return (
    <div ref={ref}>
      {show ? (
        <Suspense fallback={<ClubOnboardingPlaceholder />}>
          <ClubOnboarding />
        </Suspense>
      ) : (
        <ClubOnboardingPlaceholder />
      )}
    </div>
  );
}
