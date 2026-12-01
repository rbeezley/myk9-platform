import { PendingEntryCopyProvider } from '@/features/_shared/landing/PendingEntryCopyContext';
import { NO_CLASSES_COPY } from '@/features/_shared/landing/pendingEntryCopy';
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { TopStrip } from '../sections/TopStrip';
import { FinalCtaSection } from '../sections/FinalCtaSection';

const ENTRY_URL = '/shows/show-1/register';

describe('FieldGuide Enter CTA gating', () => {
  describe('TopStrip', () => {
    const baseProps = {
      showCode: 'AKC-2026',
      licenseLanguage: 'AKC Licensed Trial',
      entryWizardUrl: ENTRY_URL,
      classesHref: null,
      entryLimit: 360,
      entryLimitText: '360 entries',
    };

    it('labels its section navigation with descriptive link names', () => {
      render(<TopStrip {...baseProps} />);

      const nav = screen.getByRole('navigation', { name: 'Show sections' });
      expect(within(nav).getByRole('link', { name: 'Welcome' })).toHaveAttribute('href', '#§01');
      expect(screen.getByRole('link', { name: 'Enter show' })).toHaveAttribute('href', ENTRY_URL);
    });

    it('renders the Enter link when canEnterOnline is omitted (default true)', () => {
      render(<TopStrip {...baseProps} />);
      const link = screen.getByRole('link', { name: /enter/i });
      expect(link).toHaveAttribute('href', ENTRY_URL);
    });

    it('renders the Enter link when canEnterOnline is true', () => {
      render(<TopStrip {...baseProps} canEnterOnline />);
      const link = screen.getByRole('link', { name: /enter/i });
      expect(link).toHaveAttribute('href', ENTRY_URL);
    });

    it('hides the Enter link and shows fallback when canEnterOnline is false', () => {
      render(
        <PendingEntryCopyProvider value={NO_CLASSES_COPY}>
          <TopStrip {...baseProps} canEnterOnline={false} />
        </PendingEntryCopyProvider>
      );
      expect(screen.queryByRole('link', { name: /enter/i })).toBeNull();
      expect(screen.getByText('Classes pending')).toBeInTheDocument();
    });

    it('shows closed-entry copy when entries are closed', () => {
      render(<TopStrip {...baseProps} canEnterOnline={false} entryClosed />);
      expect(screen.queryByRole('link', { name: /enter/i })).toBeNull();
      expect(screen.getByText('Entries closed')).toBeInTheDocument();
      expect(screen.queryByText('Classes pending')).not.toBeInTheDocument();
    });
  });

  describe('FinalCtaSection', () => {
    const baseProps = {
      entryWizardUrl: ENTRY_URL,
      classesHref: null,
      entryCloseDate: '2026-06-10',
      timezone: 'America/New_York',
      entryLimit: 360,
      entryLimitText: '360 entries',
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
