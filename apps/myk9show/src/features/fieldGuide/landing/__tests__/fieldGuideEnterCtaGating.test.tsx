import { PendingEntryCopyProvider } from '@/features/_shared/landing/PendingEntryCopyContext';
import { NO_CLASSES_COPY } from '@/features/_shared/landing/pendingEntryCopy';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { Hero } from '../sections/Hero';
import type { Show } from '@/types/show-types';
import type { LandingData } from '@/features/_shared/landing/landingData';
import { FinalCtaSection } from '../sections/FinalCtaSection';

const ENTRY_URL = '/shows/show-1/register';

describe('FieldGuide Enter CTA gating', () => {
  describe('Hero', () => {
    const data: LandingData = {
      clubName: 'Heartland Scent Work Club',
      showName: 'Heartland Scent Work Classic',
      showSubtitle: 'AKC Licensed Trial · 1 Trial',
      welcomeText: null,
      trialChairName: null,
      entryOpenDate: null,
      entryCloseDate: null,
      confirmationDate: null,
      trialStartDate: '2027-02-05',
      trialEndDate: '2027-02-06',
      timezone: 'America/Chicago',
      venueName: null,
      venueAddress: '100 Dog Show Lane',
      venueCity: null,
      trials: [],
      judges: [],
      entryCount: null,
      entryLimit: null,
      fees: [],
      accommodations: [],
      vetClinic: null,
      coverImageUrl: null,
      pullQuote: null,
      pullQuoteAttribution: null,
      hospitalityNotes: null,
      awardsDescription: null,
      houseRulesNotes: null,
      secretaryName: null,
      secretaryEmail: null,
      licenseLanguage: 'AKC Licensed Trial',
      memberClubLanguage: '',
      journeySteps: [],
      entryWizardUrl: ENTRY_URL,
    };
    const hero = (
      canEnterOnline: boolean,
      entryClosed = false,
      patch: Partial<LandingData> = {},
      show: Show | null = null
    ) => (
      <Hero
        show={show}
        data={{ ...data, ...patch }}
        town={null}
        mapsTarget=""
        classElements={[]}
        classesHref={null}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
      />
    );

    it('offers Enter and says entries are open', () => {
      render(hero(true));
      expect(screen.getByRole('link', { name: 'Enter this show' })).toHaveAttribute(
        'href',
        ENTRY_URL
      );
      expect(screen.getByText('Entries open')).toBeInTheDocument();
    });

    it('hides Enter and says why when entry is pending', () => {
      render(
        <PendingEntryCopyProvider value={NO_CLASSES_COPY}>{hero(false)}</PendingEntryCopyProvider>
      );
      expect(screen.queryByRole('link', { name: /enter/i })).toBeNull();
      expect(screen.getByText('Classes pending')).toBeInTheDocument();
    });

    const pricedShow = (extra: Partial<Show>) =>
      ({ preEntryFee: '25', dayOfShowFee: '35', startDate: '2027-02-05', ...extra }) as Show;
    // The charging rule reads the real clock, so each price test sets its own day.
    afterEach(() => {
      vi.useRealTimers();
    });
    const onDay = (iso: string) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(iso));
    };
    const headline = () => document.querySelector('.fgl-money > div')?.textContent;

    it('headlines the regular price once the early price has ended', () => {
      // After the discount's last day and well before show day.
      onDay('2026-12-22T15:00:00Z');
      render(
        hero(
          true,
          false,
          {
            fees: [
              { label: 'Early entry (ended)', amount: '$25.00' },
              { label: 'Regular entry', amount: '$35.00' },
            ],
          },
          pricedShow({ earlyDiscountEndsOn: '2026-12-01' })
        )
      );
      expect(headline()).toBe('Regular entry, per dog, per class$35.00Early entry (ended): $25.00');
    });

    it('headlines the day-of price on show day', () => {
      onDay('2027-02-05T15:00:00Z');
      render(
        hero(
          true,
          false,
          {
            fees: [
              { label: 'First entry', amount: '$25.00' },
              { label: 'Day-of entry', amount: '$35.00' },
            ],
          },
          pricedShow({})
        )
      );
      expect(headline()).toBe('Day-of entry, per dog, per class$35.00First entry: $25.00');
    });

    it('says entries are closed', () => {
      render(hero(false, true));
      expect(screen.queryByRole('link', { name: /enter/i })).toBeNull();
      expect(screen.getByText('Entries closed')).toBeInTheDocument();
      expect(screen.queryByText('Classes pending')).not.toBeInTheDocument();
    });
  });

  describe('FinalCtaSection', () => {
    const baseProps = {
      classesHref: null,
      entryCloseDate: '2026-06-10',
      timezone: 'America/New_York',
      entryLimit: 360,
    };

    // MYK9-633: FinalCtaSection no longer renders its own "Submit Entry"
    // button — it duplicated the top strip's "ENTER" CTA. That header CTA
    // is the page's one entry action at 640px+; below that it's joined by
    // the mobile-only StickyEntryCtaBar rendered at the end of the page
    // (covered by FieldGuideLandingPage.test.tsx, not this component in
    // isolation). The URL-display card and "See classes" link stay.
    it('never renders a Submit Entry link, regardless of canEnterOnline', () => {
      render(<FinalCtaSection {...baseProps} canEnterOnline />);
      expect(screen.queryByRole('link', { name: /submit entry/i })).toBeNull();
    });

    it('hides the link and shows fallback copy when canEnterOnline is false', () => {
      render(
        <PendingEntryCopyProvider value={NO_CLASSES_COPY}>
          <FinalCtaSection {...baseProps} canEnterOnline={false} />
        </PendingEntryCopyProvider>
      );
      expect(screen.queryByRole('link', { name: /submit entry/i })).toBeNull();
      expect(
        screen.getByText(
          'The secretary still needs to assign classes before online entry is available.'
        )
      ).toBeInTheDocument();
      expect(screen.getByText(/classes are assigned/i)).toBeInTheDocument();
    });

    it('shows closed-entry guidance when entries are closed', () => {
      render(<FinalCtaSection {...baseProps} canEnterOnline={false} entryClosed />);
      expect(screen.queryByRole('link', { name: /submit entry/i })).toBeNull();
      expect(
        screen.getByText(/Contact the show secretary for late-entry help/i)
      ).toBeInTheDocument();
      expect(screen.queryByText(/classes are assigned/i)).not.toBeInTheDocument();
    });
  });
});
