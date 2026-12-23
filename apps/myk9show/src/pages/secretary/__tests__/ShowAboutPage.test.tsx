import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';
import ShowAboutPage from '../ShowAboutPage';
import { useShowStore } from '@/store/showStore';

const harness = vi.hoisted(() => ({
  outlet: undefined as unknown,
  wifi: { data: undefined as unknown, isLoading: false, isError: false },
  policy: { data: undefined as unknown, isLoading: false, isError: false },
}));

vi.mock('@/components/shows/ShowDetails/showManagementOutlet', () => ({
  useShowManagementOutlet: () => harness.outlet,
}));
vi.mock('@/hooks/queries/useShowVenueWifi', () => ({ useShowVenueWifi: () => harness.wifi }));
vi.mock('@/features/payments/useEffectiveWithdrawalPolicy', () => ({
  useEffectiveWithdrawalPolicy: () => harness.policy,
}));
vi.mock('@/features/premium/OwnPremiumCard', () => ({
  OwnPremiumCard: () => <div id="setup-publish-premium" data-testid="own-premium-card" />,
}));
vi.mock('@/features/premium/PremiumDownloadCard', () => ({
  PremiumDownloadCard: () => <div id="setup-publish-premium" data-testid="premium-card" />,
}));
// The checklist has its own test (ShowAboutPage.premiumRequirements.test.tsx).
vi.mock('@/features/premium/usePremiumRequirements', () => ({
  usePremiumRequirements: () => ({ items: [], registry: 'AKC' }),
}));
vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({
    data: {
      chairmen: [],
      secretaries: [
        {
          personId: 'p-1',
          firstName: 'Laura',
          lastName: 'Keys',
          email: 'laura@example.test',
          role: 'secretary',
        },
      ],
      stewards: [],
    },
    isLoading: false,
  }),
}));

const show = {
  id: 'show-1',
  name: 'Heartland Classic',
  location: 'Tulsa Expo Hall, Tulsa, OK',
  clubName: 'Heartland Club',
  preEntryFee: '25',
  dayOfShowFee: '30',
  acceptCashPayments: true,
  status: 'published',
  assignedJudges: [],
} as unknown as Show;

beforeEach(() => {
  harness.outlet = {
    trials: [],
    classes: [],
    show,
    canManageShow: true,
    judges: [{ judgeId: 'j-1', judgeName: 'Pat Donovan', assignedClasses: [{}, {}, {}] }],
    managerEntryCount: 12,
  };
  harness.wifi = {
    data: { venueWifiNetwork: 'ExpoGuest', venueWifiPassword: 'dogs1234' },
    isLoading: false,
    isError: false,
  };
  harness.policy = {
    data: {
      policy: null,
      text: 'Heartland refunds: full until December 1.\nAfter that, $5.00 is kept.',
      textSource: 'club',
      registryId: 'AKC',
    },
    isLoading: false,
    isError: false,
  };
  Element.prototype.scrollIntoView = vi.fn();
});

describe('ShowAboutPage (MYK9-1683)', () => {
  it('puts Edit show, View as exhibitor and Copy link at the top, once each', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(screen.getByRole('heading', { level: 1, name: 'Show details' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^edit show$/i })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /^edit show$/i })).toHaveAttribute(
      'href',
      '/shows/show-1/about?edit=true'
    );
    expect(screen.getAllByRole('link', { name: /view as exhibitor/i })).toHaveLength(1);
    // The one preview link carries the way back to Details.
    expect(screen.getByRole('link', { name: /view as exhibitor/i }).getAttribute('href')).toContain(
      encodeURIComponent('/shows/show-1/about')
    );
    expect(screen.getAllByRole('button', { name: /copy link/i })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /^preview$/i })).toBeNull();
  });

  it('says the public page and the premium list are published apart, in two rows', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    const publishing = screen.getByRole('region', { name: 'Publishing and sharing' });
    const publicRow = document.getElementById('setup-publish-landing')!;
    expect(publishing).toContainElement(publicRow);
    expect(within(publicRow).getByText('Public page')).toBeInTheDocument();
    expect(within(publicRow).getByText('Published')).toBeInTheDocument();
    expect(within(publishing).getByTestId('premium-card')).toBeInTheDocument();
    expect(within(publicRow).getByRole('button', { name: /share/i })).toBeInTheDocument();
    // No truncated raw URL on the page.
    expect(screen.queryByText(/\/shows\/show-1$/)).toBeNull();
  });

  it('keeps the page query on Edit show and opens the public preview from View as exhibitor', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about?focus=class-1' });
    expect(screen.getByRole('link', { name: /^edit show$/i })).toHaveAttribute(
      'href',
      '/shows/show-1/about?focus=class-1&edit=true'
    );
    const preview = screen.getByRole('link', { name: /view as exhibitor/i }).getAttribute('href');
    expect(preview).toContain('preview=public');
    expect(decodeURIComponent(preview ?? '')).toContain(
      'returnTo=/shows/show-1/about?focus=class-1'
    );
  });

  it('opens a Share menu with working email and Facebook links', async () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    fireEvent.click(screen.getByRole('button', { name: /^share/i }));
    const email = await screen.findByRole('menuitem', { name: /share by email/i });
    const href = email.getAttribute('href') ?? '';
    expect(href.startsWith('mailto:?subject=Heartland%20Classic&body=')).toBe(true);
    expect(decodeURIComponent(href)).toContain(
      'Dog Show in Tulsa Expo Hall, Tulsa, OK · Heartland Club'
    );
    expect(decodeURIComponent(href)).toContain('/shows/show-1');
    const facebook = screen.getByRole('menuitem', { name: /share on facebook/i });
    expect(facebook.getAttribute('href')).toMatch(
      /^https:\/\/www\.facebook\.com\/sharer\/sharer\.php\?u=.*%2Fshows%2Fshow-1$/
    );
    expect(facebook).toHaveAttribute('target', '_blank');
  });

  it('says a draft show is not published, whatever the premium says', () => {
    harness.outlet = {
      trials: [],
      classes: [],
      show: { ...show, status: 'draft' },
      canManageShow: true,
      judges: [],
      managerEntryCount: 0,
    };
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    const publicRow = document.getElementById('setup-publish-landing')!;
    expect(within(publicRow).getByText('Not published')).toBeInTheDocument();
  });

  it('shows venue, people, entries, fees and policy at a glance, the venue once', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(screen.getAllByText('Tulsa Expo Hall, Tulsa, OK')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /view on google maps/i })).toHaveAttribute(
      'href',
      expect.stringContaining('google.com/maps')
    );
    expect(screen.getByText(/ExpoGuest/)).toBeInTheDocument();
    const people = screen.getByRole('region', { name: 'Judges and officials' });
    expect(within(people).getByText(/Pat Donovan/).textContent).toBe(
      'Pat Donovan · Judge · 3 classes'
    );
    expect(within(people).getByRole('link', { name: 'laura@example.test' })).toHaveAttribute(
      'href',
      'mailto:laura@example.test'
    );
    const entries = screen.getByRole('region', { name: 'Entries and fees' });
    expect(within(entries).getByText(/12 entries/)).toBeInTheDocument();
    expect(within(entries).getByText('Entry fee $25.00 · Day of show $30.00')).toBeInTheDocument();
    expect(within(entries).getByRole('list', { name: 'Payment methods' })).toHaveTextContent(
      'Cash'
    );
    // MYK9-1976: Details prints the text exhibitors read, here the club's, line breaks kept.
    expect(screen.getByTestId('withdrawal-policy-text').textContent).toBe(
      'Heartland refunds: full until December 1.\nAfter that, $5.00 is kept.'
    );
    expect(screen.getByText('Service fees are non-refundable.')).toBeInTheDocument();
  });

  it('previews the policy in two lines and opens every word on Read full policy', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    const text = screen.getByTestId('withdrawal-policy-text');
    expect(text).toHaveClass('line-clamp-2');
    expect(screen.queryByText(/The club’s text/)).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Read full policy' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(text).not.toHaveClass('line-clamp-2');
    expect(screen.getByText(/The club’s text/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('previews a multi-paragraph policy as clamped words and shows its paragraphs once opened (MYK9-3253)', () => {
    harness.policy = {
      data: {
        policy: null,
        text: 'First paragraph of the policy.\n\nSecond paragraph of the policy.',
        textSource: 'club',
        registryId: 'AKC',
      },
      isLoading: false,
      isError: false,
    };
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    const text = screen.getByTestId('withdrawal-policy-text');
    expect(text).toHaveClass('line-clamp-2');
    expect(text).not.toHaveClass('whitespace-pre-line');
    fireEvent.click(screen.getByRole('button', { name: 'Read full policy' }));
    expect(text).toHaveClass('whitespace-pre-line');
    expect(text).not.toHaveClass('line-clamp-2');
  });

  it('lets the header buttons wrap their labels instead of overflowing (MYK9-3253)', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    const buttons = [
      screen.getByRole('link', { name: /^edit show$/i }),
      screen.getByRole('link', { name: /view as exhibitor/i }),
      screen.getByRole('button', { name: /copy link/i }),
    ];
    for (const button of buttons) {
      expect(button).toHaveClass('whitespace-normal', 'min-w-0', 'text-center');
      expect(button).not.toHaveClass('whitespace-nowrap');
    }
  });

  it('opens the full policy when a link lands on it', async () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about#details-withdrawal-policy' });
    expect(screen.getByTestId('withdrawal-policy-text')).not.toHaveClass('line-clamp-2');
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
  });

  it('groups Access codes, Show activity and Email delivery under Tools & logs', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    const tools = screen.getByRole('region', { name: 'Tools & logs' });
    expect(within(tools).getByRole('link', { name: /access codes/i })).toBeInTheDocument();
    expect(within(tools).getByRole('button', { name: /show activity/i })).toBeInTheDocument();
    expect(within(tools).getByRole('link', { name: /email delivery/i })).toBeInTheDocument();
  });

  it('opens the Access codes panel over Details, not on Show Desk (MYK9-3253)', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    const link = screen.getByRole('link', { name: /access codes/i });
    expect(link).toHaveAttribute('href', '/shows/show-1/about?tool=access-codes');
    expect(link).toHaveTextContent('Codes for judges and ringside phones');
    expect(screen.queryByRole('button', { name: /regenerate/i })).toBeNull();
  });

  it('hides the Access codes row when Judges score on devices is off', () => {
    harness.outlet = {
      trials: [],
      classes: [],
      show: { ...show, usesDeviceScoring: false },
      canManageShow: true,
      judges: [],
      managerEntryCount: 12,
    };
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(screen.queryByRole('link', { name: /access codes/i })).toBeNull();
  });

  it('shows no Access codes row to a non-manager', () => {
    harness.outlet = {
      show,
      trials: [],
      classes: [],
      canManageShow: false,
      judges: [],
      managerEntryCount: 12,
    };
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(screen.queryByRole('link', { name: /access codes/i })).toBeNull();
  });

  it("lists the outlet's classes under their trial and judge (MYK9-3429)", () => {
    harness.outlet = {
      ...(harness.outlet as object),
      trials: [{ id: 't1', trialNumber: '1', trialDate: '2027-03-13' }],
      classes: [
        {
          id: 'c1',
          trialId: 't1',
          name: 'Container Novice',
          element: 'Container',
          level: 'Novice',
          section: '',
          judgeName: 'Pat Donovan',
          status: 'Scheduled',
        },
      ],
      classListReadState: 'ready',
    };
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    const section = screen.getByRole('region', { name: 'Classes offered' });
    expect(within(section).getByText('Container')).toBeInTheDocument();
    expect(within(section).getByText('Judge Pat Donovan, all classes')).toBeInTheDocument();
  });

  it('has nothing editable in place', () => {
    const { container } = render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(container.querySelectorAll('input, textarea, select')).toHaveLength(0);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('links to Email delivery for this show', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(screen.getByRole('link', { name: /^Email delivery/ })).toHaveAttribute(
      'href',
      '/secretary/messages?showId=show-1&view=email'
    );
  });

  it('says so when no Wi-Fi is set, and prints the default policy text when none is written', () => {
    harness.wifi = {
      data: { venueWifiNetwork: null, venueWifiPassword: null },
      isLoading: false,
      isError: false,
    };
    harness.policy = {
      data: {
        policy: null,
        text: 'Refund policy: contact the club.',
        textSource: 'default',
        registryId: 'AKC',
      },
      isLoading: false,
      isError: false,
    };
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(screen.getByText('No Wi-Fi set.')).toBeInTheDocument();
    expect(screen.getByText('Refund policy: contact the club.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Read full policy' }));
    expect(screen.getByText(/The default text/)).toBeInTheDocument();
  });

  it('does not invent empty facts when the reads are paused with nothing cached', () => {
    harness.wifi = { data: undefined, isLoading: false, isError: false };
    harness.policy = { data: undefined, isLoading: false, isError: false };
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(screen.queryByText('No Wi-Fi set.')).toBeNull();
    expect(screen.queryByTestId('withdrawal-policy-text')).toBeNull();
    expect(screen.getByText(/Wi-Fi is unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/withdrawal policy is unavailable/)).toBeInTheDocument();
  });

  it.each(['setup-publish', 'setup-publish-premium', 'setup-publish-landing'])(
    'scrolls #%s into view on arrival',
    async anchor => {
      render(<ShowAboutPage />, { initialRoute: `/shows/show-1/about#${anchor}` });
      await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
    }
  );

  it('does not scroll without a publish anchor', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('always shows the Public page row: a show is published or not, with no switch (MYK9-2054)', () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(document.getElementById('setup-publish-landing')).not.toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByTestId('premium-card')).toBeInTheDocument();
  });

  it('scrolls to the landing card when a link targets it', async () => {
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about#setup-publish-landing' });
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
    expect(
      vi
        .mocked(Element.prototype.scrollIntoView)
        .mock.contexts.some(el => (el as Element).id === 'setup-publish-landing')
    ).toBe(true);
  });

  it('swaps the generated premium card for the own-premium card when the club publishes its own', () => {
    harness.outlet = {
      trials: [],
      classes: [],
      show: { ...show, publishesOwnPremium: true } as Show,
      canManageShow: true,
      judges: [],
      managerEntryCount: 12,
    };
    render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
    expect(screen.getByTestId('own-premium-card')).toBeInTheDocument();
    expect(screen.queryByTestId('premium-card')).toBeNull();
  });

  it('follows the own-premium switch flipped locally before the cached show catches up', () => {
    useShowStore.setState({ shows: [{ ...show, publishesOwnPremium: true } as Show] });
    try {
      render(<ShowAboutPage />, { initialRoute: '/shows/show-1/about' });
      expect(screen.getByTestId('own-premium-card')).toBeInTheDocument();
    } finally {
      useShowStore.setState({ shows: [] });
    }
  });
});
