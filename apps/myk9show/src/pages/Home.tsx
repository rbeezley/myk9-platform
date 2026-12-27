import { Suspense, useEffect, useState } from 'react';
import {
  LandingHeader,
  LandingHero,
  LandingDetails,
  LandingFooter,
  HeartlandTour,
  ScreenGallery,
  DeferredClubOnboarding,
} from '@/components/landing/lifecycle';
import type { Slide, OpenGallery } from '@/components/landing/lifecycle/heartland';
import { useAuthContext } from '@/hooks/useAuthContext';
import { lazyWithRetry } from '@/utils/lazyWithRetry';

// The banner lists the signed-in account's entries for today, so a guest never sees it. Loading
// it on demand keeps its replicated-table reads out of a first-time visitor's page (MYK9-2140).
const ShowTodayBanner = lazyWithRetry(() =>
  import('@/features/show-today/ShowTodayBanner').then(module => ({
    default: module.ShowTodayBanner,
  }))
);

const Home: React.FC = () => {
  const { user } = useAuthContext();
  const signedIn = Boolean(user);
  const [gallery, setGallery] = useState<{ slides: readonly Slide[]; start: number } | null>(null);
  const open: OpenGallery = (slides, start = 0) => setGallery({ slides, start });
  useEffect(() => {
    if (window.location.hash !== '#get-started') return;
    const target = document.getElementById('get-started');
    if (!target) return;

    const frame = window.requestAnimationFrame(() => {
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    });

    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <div id="start" className="landing-v2 heartland" data-guest={user ? 'false' : 'true'}>
      <LandingHeader signedIn={signedIn} />
      {signedIn && (
        <Suspense fallback={null}>
          <ShowTodayBanner />
        </Suspense>
      )}
      <main id="main">
        <LandingHero signedIn={signedIn} />
        <HeartlandTour open={open} />
        <LandingDetails open={open} />
        <DeferredClubOnboarding />
      </main>
      <LandingFooter open={open} />
      {gallery && <ScreenGallery {...gallery} dismiss={() => setGallery(null)} />}
    </div>
  );
};
export default Home;
