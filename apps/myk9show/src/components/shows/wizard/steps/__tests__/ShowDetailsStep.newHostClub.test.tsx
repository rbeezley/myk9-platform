/**
 * MYK9-3688: a club created a moment ago (the "Add your club" handoff creates it on the server)
 * must be in the host club list without a reload, although the saved list already has clubs.
 * The real club store runs here; only the clubs replica under it is stubbed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';
import { resetClubReadinessForTests, useClubStore } from '@/store/clubStore';

const h = vi.hoisted(() => ({
  clubId: '',
  userWithRoles: null as unknown,
  updateShowData: vi.fn(),
  getAllClubs: vi.fn(),
  sync: vi.fn(),
}));

vi.mock('@/services/replication', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/replication')>()),
  replicatedClubsTable: {
    getAllClubs: h.getAllClubs,
    sync: h.sync,
    subscribe: vi.fn(() => () => {}),
    requestFullSync: vi.fn(),
  },
}));

vi.mock('@/store/wizardStore', () => ({
  useWizardStore: () => ({
    show: {
      name: '',
      organization: '',
      location: '',
      latitude: null,
      longitude: null,
      startDate: '',
      endDate: '',
      entryOpenDate: '',
      entryCloseDate: '',
      preEntryFee: 0,
      dayOfShowFee: 0,
      startingArmbandNumber: 100,
      clubId: h.clubId,
      officials: { secretary: [], chairman: [], steward: [] },
      judgeIds: [],
      acceptCheckPayments: false,
      acceptCashPayments: false,
    },
    trials: [],
    cloneHydration: { status: 'idle', sourceShowId: null, sourceShowName: null },
    updateShowData: h.updateShowData,
    addJudgeToShow: vi.fn(),
    removeJudgeFromShow: vi.fn(),
    judgeDetails: {},
  }),
}));

vi.mock('@/store/userStore', () => ({
  useUserStore: vi.fn(() => ({ people: [], loadPeople: vi.fn(), loadUsers: vi.fn() })),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: h.userWithRoles, hasRole: () => false }),
}));
vi.mock('../CloneFromShowCombobox', () => ({ CloneFromShowCombobox: () => null }));
vi.mock('../CloneStatusBanner', () => ({ CloneStatusBanner: () => null }));
vi.mock('@/features/maps/VenueAddressAutocomplete', () => ({
  VenueAddressAutocomplete: () => <div />,
}));
vi.mock('@/components/common/LazyComponents', () => ({ VenuePinMap: () => null }));

import { ShowDetailsStep } from '../ShowDetailsStep';

const row = (id: string, name: string) => ({ id, name, city: 'Denver', state: 'CO' });
const OLD_CLUB = row('club-old', 'Old Dog Club');
const NEW_CLUB = row('club-new', 'Brand New Club');

const secretaryOf = (clubId: string) => ({
  id: 'auth-uid',
  roles: [UserRole.SECRETARY],
  permissions: [],
  scopes: [
    {
      userId: 'auth-uid',
      roleId: UserRole.SECRETARY,
      scopeType: ScopeType.CLUB,
      scopeId: clubId,
      createdAt: new Date(0),
    },
  ],
});

describe('ShowDetailsStep lists a just-created host club (MYK9-3688)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    h.clubId = '';
    h.userWithRoles = null;
    let saved = [OLD_CLUB];
    h.getAllClubs.mockImplementation(async () => saved);
    h.sync.mockImplementation(async () => {
      saved = [OLD_CLUB, NEW_CLUB];
      return { success: true };
    });
    // The app loaded the club list before the new club existed.
    resetClubReadinessForTests('auth-uid');
    useClubStore.setState({ clubs: [] });
    await useClubStore.getState().loadClubs();
  });

  it('fetches and names the club the draft points at', async () => {
    h.clubId = 'club-new';
    render(<ShowDetailsStep part="basics" />);
    await waitFor(() => expect(screen.getAllByText(/Brand New Club/).length).toBeGreaterThan(0));
  });

  it("fetches and selects the secretary's only club", async () => {
    h.userWithRoles = secretaryOf('club-new');
    render(<ShowDetailsStep part="basics" />);
    await waitFor(() => expect(h.updateShowData).toHaveBeenCalledWith({ clubId: 'club-new' }));
  });
});
