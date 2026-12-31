import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { scrollHeroEnterAway } from '@/test/utils/scrollHeroEnterAway';
import { HeadlineLandingPage } from '../HeadlineLandingPage';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import { PendingEntryCopyProvider } from '@/features/_shared/landing/PendingEntryCopyContext';
import {
  CARD_PAUSED_COPY,
  NO_CLASSES_COPY,
  SHOW_FULL_COPY,
} from '@/features/_shared/landing/pendingEntryCopy';
import { ShowFullStateContext } from '@/features/_shared/landing/showWaitlistContext';
import { ShowHasHappenedContext } from '@/features/_shared/landing/lateEntryContactContext';

const landingDataState = vi.hoisted(() => ({
  trials: [
    { id: 'trial-1', trialNumber: 1, date: '2026-06-12', judgeName: 'Cynthia Beagles' },
    { id: 'trial-2', trialNumber: 2, date: '2026-06-13', judgeName: 'Marcus Whitfield' },
  ] as Array<{ id: string; trialNumber: number; date: string; judgeName: string }>,
  showName: 'Spring Scent Work Trial',
  entryCount: 137,
  entryLimit: 360 as number | null,
  entryClosed: false,
  judges: [
    {
      id: 'judge-1',
      name: 'Cynthia Beagles',
      city: 'Austin, TX',
      trials: ['I'],
      elements: ['Containers', 'Interiors'],
    },
  ] as Array<{
    id: string;
    name: string;
    city: string | null;
    trials: string[];
    elements: string[];
  }>,
}));

vi.mock('@/features/headline/fonts', () => ({
  ensureHeadlineFontsLoaded: vi.fn(),
}));

vi.mock('@/features/_shared/hooks/useEntryCountdown', () => ({
  useEntryCountdown: () => ({
    days: 12,
    hours: 6,
    minutes: 38,
    seconds: 4,
    closed: landingDataState.entryClosed,
    closeAhead: !landingDataState.entryClosed,
    hasTarget: true,
  }),
}));

vi.mock('@/features/heritage/landing/useHeritageLandingData', () => ({
  useHeritageLandingData: () => ({
    clubName: 'Bexar County Kennel Club',
    showName: landingDataState.showName,
    showSubtitle: 'AKC Licensed Trial · 2 Trials',
    welcomeText: null,
    trialChairName: null,
    entryOpenDate: '2026-04-15',
    entryCloseDate: '2026-06-03',
    confirmationDate: '2026-06-06',
    trialStartDate: '2026-06-12',
    trialEndDate: '2026-06-14',
    timezone: 'America/Chicago',
    venueName: 'Live Oak Civic Center',
    venueAddress: '8101 Pat Booker Rd',
    venueCity: 'San Antonio, TX',
    trials: landingDataState.trials,
    judges: landingDataState.judges,
    entryCount: landingDataState.entryCount,
    entryLimit: landingDataState.entryLimit,
    fees: [{ label: 'Entry fee', amount: '$25.00' }],
    officers: [{ title: 'Trial Chair', name: 'Sarah Whitman' }],
    accommodations: [{ name: 'Hampton Inn Live Oak', address: '0.4 mi', phone: '(210) 555-0100' }],
    hospitalityNotes: 'Lunch and refreshments provided.',
    awardsDescription: 'Rosettes for first through fourth.',
    houseRulesNotes: 'Indoor climate-controlled facility.',
    secretaryName: 'James Nakamura',
    secretaryEmail: 'secretary@example.com',
    licenseLanguage: 'AKC Licensed Scent Work Trial',
    memberClubLanguage: 'A member club of the American Kennel Club.',
    journeySteps: [
      {
        date: '2026-06-03',
        label: 'Entries close',
        description: 'Final deadline for all entries',
        status: 'active',
      },
    ],
    entryWizardUrl: '/shows/show-1/register',
  }),
}));

describe('HeadlineLandingPage', () => {
  const originalTimezone = process.env.TZ;

  afterEach(() => {
    landingDataState.trials = [
      { id: 'trial-1', trialNumber: 1, date: '2026-06-12', judgeName: 'Cynthia Beagles' },
      { id: 'trial-2', trialNumber: 2, date: '2026-06-13', judgeName: 'Marcus Whitfield' },
    ];
    landingDataState.showName = 'Spring Scent Work Trial';
    landingDataState.entryCount = 137;
    landingDataState.entryLimit = 360;
    landingDataState.entryClosed = false;
    landingDataState.judges = [
      {
        id: 'judge-1',
        name: 'Cynthia Beagles',
        city: 'Austin, TX',
        trials: ['I'],
        elements: ['Containers', 'Interiors'],
      },
    ];
    if (originalTimezone) {
      process.env.TZ = originalTimezone;
    } else {
      delete process.env.TZ;
    }
  });

  it('renders the Headline masthead, sections, and entry call to action', () => {
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.getByRole('heading', { name: /Spring Scent Work Trial/i })).toBeTruthy();
    expect(screen.getAllByText('Bexar County Kennel Club').length).toBeGreaterThan(0);
    expect(screen.getByText('Cynthia Beagles')).toBeTruthy();
    expect(screen.getAllByText('$25')).toHaveLength(2);
    expect(screen.getByText('137')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /enter this show/i })[0]).toHaveAttribute(
      'href',
      '/shows/show-1/register'
    );
  });

  it('says each entry fee is charged per class, as checkout does (MYK9-3381)', () => {
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);
    expect(screen.getAllByText('per dog, per class')).toHaveLength(2);
    expect(screen.queryByText(/per trial/i)).toBeNull();
  });

  it('Format row counts trials and never reads "To be announced trials"', () => {
    const formatRow = () => screen.getByText('Format').closest('tr');

    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);
    expect(formatRow()?.querySelector('td')?.textContent).toBe('2 trials');
    cleanup();

    landingDataState.trials = [landingDataState.trials[0]];
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);
    expect(formatRow()?.querySelector('td')?.textContent).toBe('1 trial');
    cleanup();

    landingDataState.trials = [];
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);
    expect(formatRow()?.querySelector('td')?.textContent).toBe('To be announced');
    expect(screen.queryByText(/To be announced trials?/)).toBeNull();
  });

  it('titles the judges section by what the data says', () => {
    const { unmount } = render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);
    expect(screen.getByRole('heading', { name: 'The bench is set.' })).toBeTruthy();
    expect(screen.queryByText('Judges to be announced.')).toBeNull();
    unmount();

    landingDataState.judges = [];
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);
    expect(screen.getByRole('heading', { name: 'Judges to be announced.' })).toBeTruthy();
    expect(screen.queryByText('The bench is set.')).toBeNull();
    expect(screen.queryByText('Judges to be announced')).toBeNull();
  });

  it('states the entry limit in plain words', () => {
    landingDataState.entryLimit = null;
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);
    expect(screen.getAllByText('Limits apply per day').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Limit TBD/)).toBeNull();
  });

  it('keeps both wide tables in keyboard-reachable scroll regions', () => {
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.getByRole('region', { name: 'Entry details table' })).toHaveAttribute(
      'tabindex',
      '0'
    );
    expect(screen.getByRole('region', { name: 'Entry limits table' })).toHaveAttribute(
      'tabindex',
      '0'
    );
  });

  it('says on the front page how long entries stay open (MYK9-3404)', () => {
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.getByText('Entries are open · closes in 12 days')).toBeTruthy();
  });

  it('gives a waitlist no day count, since it can close before entries do', () => {
    render(
      <ShowFullStateContext.Provider value="waitlist">
        <HeadlineLandingPage show={null} trial={null} allTrials={[]} />
      </ShowFullStateContext.Provider>
    );

    expect(screen.getByText('Full: waitlist open')).toBeTruthy();
    expect(screen.queryByText(/closes in/)).toBeNull();
  });

  it('states a full show in the nav as text, not as a button (MYK9-3490)', () => {
    render(
      <PendingEntryCopyProvider value={SHOW_FULL_COPY}>
        <HeadlineLandingPage
          show={null}
          trial={null}
          allTrials={[]}
          entryPendingReason="show_full"
        />
      </PendingEntryCopyProvider>
    );

    const nav = screen.getByRole('navigation', { name: 'Show sections' });
    expect(within(nav).getByText('Full')).toHaveClass('hd-nav-state');
  });

  it('keeps date-only show dates on their own day east of Greenwich', () => {
    process.env.TZ = 'Asia/Tokyo';

    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.getByText('Jun 12–14')).toBeTruthy();
    expect(screen.getByText('Jun 12, 2026 – Jun 14, 2026')).toBeTruthy();
  });

  it('prints the show name as the club wrote it', () => {
    landingDataState.showName = 'Pacific Northwest Scent Work';

    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Pacific Northwest Scent Work.'
    );
  });

  it('renders entry links when hasEntryClassInventory is true', () => {
    render(
      <HeadlineLandingPage show={null} trial={null} allTrials={[]} hasEntryClassInventory={true} />
    );

    expect(screen.getAllByRole('link', { name: /enter this show/i }).length).toBeGreaterThan(0);
    expect(screen.queryByText('Classes pending')).toBeNull();
  });

  it('gates every entry CTA when hasEntryClassInventory is false', () => {
    render(
      <PendingEntryCopyProvider value={NO_CLASSES_COPY}>
        <HeadlineLandingPage
          show={null}
          trial={null}
          allTrials={[]}
          hasEntryClassInventory={false}
        />
      </PendingEntryCopyProvider>
    );

    // No anchor links into the registration wizard anywhere on the page.
    expect(screen.queryByRole('link', { name: /enter this show/i })).toBeNull();
    expect(screen.queryByRole('link', { name: '/shows/show-1/register' })).toBeNull();
    const wizardLinks = screen
      .queryAllByRole('link')
      .filter(link => link.getAttribute('href') === '/shows/show-1/register');
    expect(wizardLinks).toHaveLength(0);

    // Fallback copy is shown instead.
    expect(screen.getAllByText('Classes pending')).toHaveLength(2);
    expect(
      screen.getByText('Entries are not available yet because no classes are assigned yet.')
    ).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: /Entries open when\s*classes are assigned\./i })
    ).toBeTruthy();
    expect(
      screen.getAllByText(
        'The secretary still needs to assign classes before online entry is available.'
      ).length
    ).toBeGreaterThan(0);
  });

  it('shows closed-entry guidance instead of classes-pending copy when entries are closed', () => {
    landingDataState.entryClosed = true;

    render(
      <HeadlineLandingPage show={null} trial={null} allTrials={[]} hasEntryClassInventory={true} />
    );

    expect(screen.queryByRole('link', { name: /enter this show/i })).toBeNull();
    expect(screen.getByText('Entries closed')).toHaveClass('hd-nav-cta');
    expect(screen.queryByText('Classes pending')).toBeNull();
    expect(
      screen.getAllByText(/Contact the show secretary for late-entry help/i).length
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/no classes are assigned yet/i)).toBeNull();
  });

  it('does not present unknown entry limits as a false percentage', () => {
    landingDataState.entryCount = 21;
    landingDataState.entryLimit = null;

    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.getByText('21')).toBeTruthy();
    expect(screen.queryByText('Limit not posted yet')).toBeNull();
    // The roster and the "Limits at a glance" table make the same statement (MYK9-2612).
    const roster = document.getElementById('roster') as HTMLElement;
    expect(within(roster).getAllByText('Limits apply per day')).toHaveLength(2);
    expect(screen.queryByText('/TBD')).toBeNull();
    expect(screen.queryByText('0% full')).toBeNull();
  });

  it('says the same thing as the limit line for a limit of 0', () => {
    landingDataState.entryCount = 3;
    landingDataState.entryLimit = 0;

    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.queryByText('Limit not posted yet')).toBeNull();
    const roster = document.getElementById('roster') as HTMLElement;
    expect(within(roster).getAllByText('0 entries')).toHaveLength(2);
    expect(screen.queryByText('0% full')).toBeNull();
  });
});

describe('HeadlineLandingPage — entry CTA count (MYK9-633)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    mockViewportWidth(1280);
  });

  it('renders exactly one entry CTA at desktop width', () => {
    mockViewportWidth(1280);
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.getAllByRole('link', { name: /enter this show/i })).toHaveLength(1);
  });

  it('offers only the hero button at the top of a 375px page (MYK9-3869)', () => {
    mockViewportWidth(375);
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    expect(screen.getAllByRole('link', { name: /enter this show/i })).toHaveLength(1);
  });

  it('adds the bottom bar, same name and href, once the hero button scrolls away', () => {
    mockViewportWidth(375);
    scrollHeroEnterAway('.hd-hero__enter');
    render(<HeadlineLandingPage show={null} trial={null} allTrials={[]} />);

    const bar = screen.getByRole('region', { name: /enter this show/i });
    // The hero's button, the strip's, and the bar's: one name, one copy, one destination.
    const links = screen.getAllByRole('link', { name: /enter this show/i });
    expect(links).toHaveLength(3);
    expect(links).toContain(within(bar).getByRole('link', { name: /enter this show/i }));
    expect(new Set(links.map(link => link.textContent?.trim().toLowerCase())).size).toBe(1);
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/shows/show-1/register');
    }
    // No differently named link to the same place slipped in beside them.
    expect(document.querySelectorAll('a[href="/shows/show-1/register"]')).toHaveLength(3);
  });
});

describe('HeadlineLandingPage - final section says why entry is unavailable once (MYK9-1438)', () => {
  afterEach(() => {
    landingDataState.entryClosed = false;
  });

  // The hero has its own (differently led) explanation; this pins the final section only.
  const finalSection = () => {
    const section = document.querySelector<HTMLElement>('section.hd-final');
    if (!section) throw new Error('final section not rendered');
    return section;
  };

  it('renders the closed-entries sentence once', () => {
    landingDataState.entryClosed = true;
    render(
      <HeadlineLandingPage show={null} trial={null} allTrials={[]} hasEntryClassInventory={true} />
    );
    expect(
      within(finalSection()).getAllByText(/Contact the show secretary for late-entry help/i)
    ).toHaveLength(1);
  });

  it('renders the past-show sentence once', () => {
    landingDataState.entryClosed = true;
    render(
      <ShowHasHappenedContext.Provider value={true}>
        <HeadlineLandingPage show={null} trial={null} allTrials={[]} hasEntryClassInventory />
      </ShowHasHappenedContext.Provider>
    );
    expect(within(finalSection()).getAllByText('This show has already taken place.')).toHaveLength(
      1
    );
  });

  it('renders the classes-pending sentence once', () => {
    render(
      <PendingEntryCopyProvider value={NO_CLASSES_COPY}>
        <HeadlineLandingPage
          show={null}
          trial={null}
          allTrials={[]}
          hasEntryClassInventory={false}
        />
      </PendingEntryCopyProvider>
    );
    expect(
      within(finalSection()).getAllByText(
        'The secretary still needs to assign classes before online entry is available.'
      )
    ).toHaveLength(1);
  });
});

describe('HeadlineLandingPage — card entries paused (MYK9-2192)', () => {
  it('makes no open-entries claim when card entries are paused', () => {
    render(
      <PendingEntryCopyProvider value={CARD_PAUSED_COPY}>
        <HeadlineLandingPage
          show={{ id: 'show-1', name: 'x' } as never}
          trial={null}
          allTrials={[]}
          hasEntryClassInventory
          entryPendingReason="card_entries_paused"
        />
      </PendingEntryCopyProvider>
    );
    expect(screen.queryByText(/accepting entries/)).not.toBeInTheDocument();
  });
});
