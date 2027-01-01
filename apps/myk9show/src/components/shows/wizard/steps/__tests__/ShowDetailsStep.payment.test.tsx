import { render, screen } from '@/test/utils/testUtils';
import { fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useWizardStore } from '@/store/wizardStore';

const mockUpdateShowData = vi.fn();

vi.mock('@/store/wizardStore', () => ({
  useWizardStore: vi.fn(() => ({
    show: {
      name: '',
      organization: '',
      location: '100 Old Venue Road',
      latitude: 36.15,
      longitude: -95.99,
      startDate: '',
      endDate: '',
      entryOpenDate: '',
      entryCloseDate: '',
      preEntryFee: 0,
      dayOfShowFee: 0,
      startingArmbandNumber: 100,
      clubId: '',
      officials: { secretary: [], chairman: [], steward: [] },
      judgeIds: [],
      acceptCheckPayments: false,
      acceptCashPayments: false,
      style: 'monogram',
    },
    trials: [],
    cloneHydration: { status: 'idle', sourceShowId: null, sourceShowName: null },
    updateShowData: mockUpdateShowData,
    addJudgeToShow: vi.fn(),
    removeJudgeFromShow: vi.fn(),
    judgeDetails: {},
  })),
}));

vi.mock('@/store/clubStore', () => ({
  useClubStore: (selector: (s: unknown) => unknown) =>
    selector({ clubs: [], ensureClubsReady: vi.fn().mockResolvedValue(undefined) }),
}));

vi.mock('@/store/userStore', () => ({
  useUserStore: vi.fn(() => ({ people: [], loadPeople: vi.fn() })),
}));

vi.mock('@/hooks/useUserClubIds', () => ({
  useUserClubIds: vi.fn(() => null),
}));

vi.mock('../CloneFromShowCombobox', () => ({
  CloneFromShowCombobox: () => <div data-testid="clone-from-show" />,
}));

// Its own behaviour is covered in CloneStatusBanner.test.tsx; here only its placement.
vi.mock('../CloneStatusBanner', () => ({
  CloneStatusBanner: () => <div data-testid="clone-status-banner" />,
}));

import { ShowDetailsStep } from '../ShowDetailsStep';

describe('ShowDetailsStep — Payment Methods section', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the Fees & Payments heading with Payment Methods folded in', () => {
    render(<ShowDetailsStep part="entries" />);
    expect(screen.getByText('Fees & Payments')).toBeInTheDocument();
    // The old standalone "Payment Methods" heading is gone — the accept-check /
    // accept-cash checkboxes now live under the Fees & Payments group.
    expect(screen.queryByText('Payment Methods')).not.toBeInTheDocument();
  });

  it('locks show-detail editing while a clone snapshot is loading', () => {
    const currentState = useWizardStore();
    vi.mocked(useWizardStore).mockReturnValueOnce({
      ...currentState,
      cloneHydration: {
        status: 'hydrating',
        sourceShowId: 'source-1',
        sourceShowName: 'Cloned show',
      },
    });

    render(<ShowDetailsStep part="entries" />);

    const lockedForm = screen.getByTestId('clone-locked-show-details');
    expect(lockedForm).toHaveAttribute('inert');
    expect(lockedForm).toHaveAttribute('aria-busy', 'true');
  });

  // MYK9-604: a clone replaces the draft's organization with the source show's. On an
  // existing show (add-trials / add-classes) that would send a foreign organization to a
  // show whose organization is fixed, so cloning is a create-only starting point.
  it('offers clone-from-show, with its status banner beside the picker, on Start', () => {
    render(<ShowDetailsStep part="start" mode="create" />);
    expect(screen.getByTestId('clone-from-show')).toBeInTheDocument();
    expect(screen.getByTestId('clone-status-banner')).toBeInTheDocument();
  });

  it('keeps the clone status, without the picker, on Basics', () => {
    render(<ShowDetailsStep part="basics" mode="create" />);
    expect(screen.queryByTestId('clone-from-show')).not.toBeInTheDocument();
    expect(screen.getByTestId('clone-status-banner')).toBeInTheDocument();
  });

  it.each(['add-trials', 'add-classes'] as const)('does not offer clone in %s mode', mode => {
    render(<ShowDetailsStep part="basics" mode={mode} persistedOrganization="AKC" />);
    expect(screen.queryByTestId('clone-from-show')).not.toBeInTheDocument();
    expect(screen.queryByTestId('clone-status-banner')).not.toBeInTheDocument();
  });

  // MYK9-2048: a club not listed is asked for on the one form, the home page form.
  it('sends a club that is not listed to the home page form', () => {
    render(<ShowDetailsStep part="basics" />, {
      initialRoute: '/secretary/create-show/wizard?source=club-handoff',
    });

    expect(
      screen.getByRole('link', { name: "Your club isn't listed? Add your club" })
    ).toHaveAttribute(
      'href',
      '/?onboarding=true&returnTo=%2Fsecretary%2Fcreate-show%2Fwizard%3Fsource%3Dclub-handoff#get-started'
    );
  });

  // The returned club is ignored when editing an existing show, and the round trip would rebuild
  // the draft from the saved show, so the handoff is not offered there.
  it.each(['add-trials', 'add-classes'] as const)('offers no add-club link in %s mode', mode => {
    render(<ShowDetailsStep part="basics" mode={mode} persistedOrganization="AKC" />);
    expect(screen.queryByRole('link', { name: /add your club/i })).not.toBeInTheDocument();
  });

  // MYK9-2164: online entries are always on, so the wizard offers no way to turn them off.
  it('offers no online entries switch', () => {
    render(<ShowDetailsStep part="entries" />);
    expect(screen.queryByRole('switch', { name: /online entries/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/accept online entries/i)).not.toBeInTheDocument();
  });

  it('renders an unchecked Check checkbox', () => {
    render(<ShowDetailsStep part="entries" />);
    const checkbox = screen.getByRole('checkbox', { name: /check \(pay at show\)/i });
    expect(checkbox).not.toBeChecked();
  });

  it('renders an unchecked Cash checkbox', () => {
    render(<ShowDetailsStep part="entries" />);
    const checkbox = screen.getByRole('checkbox', { name: /cash \(pay at show\)/i });
    expect(checkbox).not.toBeChecked();
  });

  it('calls updateShowData with acceptCheckPayments: true when Check is toggled on', async () => {
    const user = userEvent.setup();
    render(<ShowDetailsStep part="entries" />);
    await user.click(screen.getByRole('checkbox', { name: /check \(pay at show\)/i }));
    expect(mockUpdateShowData).toHaveBeenCalledWith({ acceptCheckPayments: true });
  });

  it('calls updateShowData with acceptCashPayments: true when Cash is toggled on', async () => {
    const user = userEvent.setup();
    render(<ShowDetailsStep part="entries" />);
    await user.click(screen.getByRole('checkbox', { name: /cash \(pay at show\)/i }));
    expect(mockUpdateShowData).toHaveBeenCalledWith({ acceptCashPayments: true });
  });

  it('keeps Starting Armband collapsed by default', () => {
    render(<ShowDetailsStep part="entries" />);
    // Role queries exclude hidden/unmounted nodes, so this holds whether Base UI
    // unmounts the closed panel or just hides it.
    expect(screen.queryByRole('combobox', { name: /premium list style/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('spinbutton', { name: /starting armband number/i })
    ).not.toBeInTheDocument();
  });

  it('shows the premium style in view and keeps the armband under More options (MYK9-3405)', async () => {
    const user = userEvent.setup();
    render(<ShowDetailsStep part="entries" />);
    expect(screen.getByText('Premium style: Monogram')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change style' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /more options/i }));
    expect(
      await screen.findByRole('spinbutton', { name: /starting armband number/i })
    ).toBeInTheDocument();
  });

  it('uses single-column field groups on mobile with desktop two-column restoration', () => {
    const basics = render(<ShowDetailsStep part="basics" />);
    const basicGrid = screen.getByLabelText(/show name/i).closest('[class*="grid"]');
    expect(basicGrid?.className).toContain('grid-cols-1');
    expect(basicGrid?.className).toContain('md:grid-cols-2');
    const showDatesGroup = screen.getByText(/show dates/i).closest('div');
    expect(showDatesGroup?.className).toContain('md:col-span-2');
    basics.unmount();

    const entries = render(<ShowDetailsStep part="entries" />);
    const entryPeriodGroup = screen.getByText(/entry period/i).closest('div');
    expect(entryPeriodGroup?.className).toContain('md:col-span-2');
    entries.unmount();

    render(<ShowDetailsStep part="officials" />);
    const officialsSection = screen.getByText('Show officials').closest('div');
    const officialsGrid = officialsSection?.querySelector('[class*="grid"]');
    expect(officialsGrid?.className).toContain('grid-cols-1');
    expect(officialsGrid?.className).toContain('md:grid-cols-2');
  });
});

describe('ShowDetailsStep — Step-1 grouping', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // MYK9-3047: the groups are three steps now, each showing only its own.
  it('renders each step with only its own group headings and fields', () => {
    const basics = render(<ShowDetailsStep part="basics" />);
    expect(screen.getByRole('heading', { name: 'Basics' })).toBeInTheDocument();
    expect(screen.getByTestId('show-dates-field')).toBeInTheDocument();
    expect(screen.queryByTestId('show-entry-period-field')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Fees & Payments' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Show officials' })).not.toBeInTheDocument();
    basics.unmount();

    const entries = render(<ShowDetailsStep part="entries" />);
    expect(screen.getByRole('heading', { name: 'Entry dates and fees' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Fees & Payments' })).toBeInTheDocument();
    expect(screen.getByTestId('show-entry-period-field')).toBeInTheDocument();
    expect(screen.queryByTestId('show-dates-field')).not.toBeInTheDocument();
    expect(screen.queryByTestId('clone-from-show')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Basics' })).not.toBeInTheDocument();
    entries.unmount();

    render(<ShowDetailsStep part="officials" />);
    expect(screen.getByRole('heading', { name: 'Show officials' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Fees & Payments' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('clone-from-show')).not.toBeInTheDocument();
  });

  it('invalidates the confirmed venue pin when the address changes', () => {
    render(<ShowDetailsStep part="basics" />);

    fireEvent.change(screen.getByLabelText(/location/i), {
      target: { value: '200 New Venue Road' },
    });

    expect(mockUpdateShowData).toHaveBeenCalledWith({
      location: '200 New Venue Road',
      latitude: null,
      longitude: null,
    });
  });

  it('folds Host Club into Basics — no standalone Club Information heading', () => {
    render(<ShowDetailsStep part="basics" />);
    expect(screen.getByText('Host Club')).toBeInTheDocument();
    expect(screen.queryByText('Club Information')).not.toBeInTheDocument();
    // Host Club sits inside the Basics group, alongside the Show Name field.
    const basics = screen.getByRole('heading', { name: 'Basics' }).closest('div');
    expect(basics).not.toBeNull();
    expect(within(basics as HTMLElement).getByText('Host Club')).toBeInTheDocument();
    expect(within(basics as HTMLElement).getByLabelText(/show name/i)).toBeInTheDocument();
  });

  it.each(['add-trials', 'add-classes'] as const)(
    'keeps the persisted organization locked in %s mode even when the child snapshot is empty',
    mode => {
      render(<ShowDetailsStep part="basics" mode={mode} persistedOrganization="UKC" />);

      const organization = screen.getByRole('combobox', { name: /organization/i });
      expect(organization).toBeDisabled();
      expect(organization).toHaveTextContent('UKC');
      expect(screen.getByTestId('organization-guidance')).toHaveTextContent(
        /create a separate show/i
      );
    }
  );
});

describe('ShowDetailsStep — Junior Handler Fee wiring', () => {
  it('offers the field when creating a show', () => {
    render(<ShowDetailsStep part="entries" />);
    expect(screen.getByLabelText(/Junior Handler Fee/i)).toBeInTheDocument();
  });

  it.each(['add-trials', 'add-classes'] as const)(
    'hides the field when the wizard is adding to an existing show (%s)',
    mode => {
      render(<ShowDetailsStep part="entries" mode={mode} persistedOrganization="AKC" />);
      expect(screen.queryByLabelText(/Junior Handler Fee/i)).toBeNull();
      // Positive control: the sibling fee is still rendered.
      expect(screen.getByLabelText(/Day-of-Show Fee/i)).toBeInTheDocument();
    }
  );
});
