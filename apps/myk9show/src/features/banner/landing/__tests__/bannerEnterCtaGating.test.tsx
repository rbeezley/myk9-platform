import { PendingEntryCopyProvider } from '@/features/_shared/landing/PendingEntryCopyContext';
import { ShowFullStateContext } from '@/features/_shared/landing/showWaitlistContext';
import { NO_CLASSES_COPY } from '@/features/_shared/landing/pendingEntryCopy';
import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { FlagMasthead } from '../sections/FlagMasthead';
import { StickyNav } from '../sections/StickyNav';
import { FinalFlagBand } from '../sections/FinalFlagBand';
import { deriveBannerBrandColors } from '../../hooks/useBannerBrandColor';

const brandColors = deriveBannerBrandColors('#1a5fb4');

const mastheadProps = {
  brandColors,
  showName: 'Spring Classic',
  showSubtitle: 'AKC Licensed Trial',
  clubName: 'Riverbend Kennel Club',
  trialStartDate: '2026-07-01',
  trialEndDate: '2026-07-02',
  entryCloseDate: '2026-06-20',
  venue: 'Springfield',
  timezone: 'America/New_York',
  classesHref: null,
};

const stickyNavProps = {
  entryWizardUrl: '/shows/abc/register',
  entryCount: 42,
  entryLimit: 100,
};

const finalBandProps = {
  brandColors,
  classesHref: null,
  entryCloseDate: '2026-06-20',
  timezone: 'America/New_York',
};

describe('Banner Enter CTA gating', () => {
  describe('FlagMasthead', () => {
    // The masthead holds the page's entry action; StickyNav takes it over once it scrolls away
    // (MYK9-3403), and the final band never has one (MYK9-633).
    it('renders the entry link while entries are open', () => {
      render(
        <FlagMasthead
          {...mastheadProps}
          entryCloseDate="2099-06-20"
          entryWizardUrl="/shows/abc/register"
        />
      );
      expect(screen.getByRole('link', { name: 'Enter This Show' })).toHaveAttribute(
        'href',
        '/shows/abc/register'
      );
    });

    it('states no countdown for a waitlisted show, whose waitlist may close first', () => {
      render(
        <ShowFullStateContext.Provider value="waitlist">
          <FlagMasthead {...mastheadProps} entryCloseDate="2099-06-20" />
        </ShowFullStateContext.Provider>
      );
      expect(screen.getByText('Full: waitlist open')).toBeInTheDocument();
      expect(screen.queryByText(/closes in/)).not.toBeInTheDocument();
    });

    it('shows the pending-classes fallback when canEnterOnline is false', () => {
      render(
        <PendingEntryCopyProvider value={NO_CLASSES_COPY}>
          <FlagMasthead {...mastheadProps} entryCloseDate="2099-06-20" canEnterOnline={false} />
        </PendingEntryCopyProvider>
      );
      expect(screen.queryByRole('link', { name: 'Enter This Show' })).not.toBeInTheDocument();
      expect(
        screen.getByText('Entries are not available yet because no classes are assigned yet.')
      ).toBeInTheDocument();
    });

    it('shows closed-entry guidance when entries are closed', () => {
      render(<FlagMasthead {...mastheadProps} canEnterOnline={false} />);
      expect(screen.queryByRole('link', { name: 'Enter This Show' })).not.toBeInTheDocument();
      expect(
        screen.getByText(/Contact the show secretary for late-entry help/i)
      ).toBeInTheDocument();
      expect(screen.queryByText(/classes are assigned/i)).not.toBeInTheDocument();
    });
  });

  describe('StickyNav', () => {
    // MYK9-633 round 3: round 2 dropped the live entry-count status while
    // adding the CTA -- the issue asked for one CTA, not the removal of
    // status copy (poster's equivalent StickyNav kept its own). Restored.
    it('shows the live entry-count status alongside the CTA', () => {
      render(<StickyNav {...stickyNavProps} />);
      expect(screen.getByText('Entries open · 42 / 100')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Enter this show' })).toBeInTheDocument();
    });

    it('falls back to a count-unavailable status when entryCount is null', () => {
      render(<StickyNav {...stickyNavProps} entryCount={null} />);
      expect(screen.getByText('Entries open · count unavailable')).toBeInTheDocument();
    });

    it('renders the Enter link when canEnterOnline is omitted (default true)', () => {
      render(<StickyNav {...stickyNavProps} />);
      const link = screen.getByRole('link', { name: 'Enter this show' });
      expect(link).toHaveAttribute('href', '/shows/abc/register');
    });

    it('renders the Enter link when canEnterOnline is true', () => {
      render(<StickyNav {...stickyNavProps} canEnterOnline />);
      expect(screen.getByRole('link', { name: 'Enter this show' })).toBeInTheDocument();
    });

    it('replaces the Enter link with a "Classes pending" fallback when canEnterOnline is false', () => {
      render(
        <PendingEntryCopyProvider value={NO_CLASSES_COPY}>
          <StickyNav {...stickyNavProps} canEnterOnline={false} />
        </PendingEntryCopyProvider>
      );
      expect(screen.queryByRole('link', { name: 'Enter this show' })).not.toBeInTheDocument();
      // The status line and the CTA slot say the same thing; neither claims entries are open.
      expect(screen.getAllByText('Classes pending')).toHaveLength(2);
      expect(screen.queryByText(/Entries open ·/)).not.toBeInTheDocument();
    });

    it('shows closed-entry copy when entries are closed', () => {
      render(<StickyNav {...stickyNavProps} canEnterOnline={false} entryClosed />);
      expect(screen.queryByRole('link', { name: 'Enter this show' })).not.toBeInTheDocument();
      expect(screen.getAllByText('Entries closed')).toHaveLength(2);
      expect(screen.queryByText('Classes pending')).not.toBeInTheDocument();
    });
  });

  describe('FinalFlagBand', () => {
    // MYK9-633: FinalFlagBand no longer renders its own "Enter this show"
    // link at all — it duplicated the masthead's CTA. The header/masthead
    // CTA is the page's one entry action at 640px+; below that it's joined
    // by the mobile-only StickyEntryCtaBar rendered at the end of the page
    // (covered by BannerLandingPage.test.tsx, not this component in
    // isolation).
    it('never renders an entry link, regardless of canEnterOnline', () => {
      render(<FinalFlagBand {...finalBandProps} canEnterOnline />);
      expect(screen.queryByRole('link', { name: 'Enter this show' })).not.toBeInTheDocument();
    });

    it('hides the Enter link and shows the fallback when canEnterOnline is false', () => {
      render(
        <PendingEntryCopyProvider value={NO_CLASSES_COPY}>
          <FinalFlagBand {...finalBandProps} canEnterOnline={false} />
        </PendingEntryCopyProvider>
      );
      expect(screen.queryByRole('link', { name: 'Enter this show' })).not.toBeInTheDocument();
      expect(
        screen.getByText(
          'The secretary still needs to assign classes before online entry is available.'
        )
      ).toBeInTheDocument();
      expect(screen.getByText('classes are assigned.')).toBeInTheDocument();
    });

    it('shows closed-entry guidance when entries are closed', () => {
      render(<FinalFlagBand {...finalBandProps} canEnterOnline={false} entryClosed />);
      expect(screen.queryByRole('link', { name: 'Enter this show' })).not.toBeInTheDocument();
      expect(
        screen.getByText(/Contact the show secretary for late-entry help/i)
      ).toBeInTheDocument();
      expect(screen.queryByText(/classes are assigned/i)).not.toBeInTheDocument();
    });

    it('hides the stale "Closes {date}" line once entryCloseDate is in the past', () => {
      render(<FinalFlagBand {...finalBandProps} entryCloseDate="2020-01-01" />);
      expect(screen.queryByText(/Closes/)).not.toBeInTheDocument();
    });

    it('shows the "Closes {date}" line when entryCloseDate is still in the future', () => {
      render(<FinalFlagBand {...finalBandProps} entryCloseDate="2099-01-01" />);
      expect(screen.getByText(/Closes/)).toBeInTheDocument();
    });

    it('shows no "Closes" line when entryCloseDate is not set (fails open, no false claim either way)', () => {
      render(<FinalFlagBand {...finalBandProps} entryCloseDate={null} />);
      expect(screen.queryByText(/Closes/)).not.toBeInTheDocument();
    });
  });
});
