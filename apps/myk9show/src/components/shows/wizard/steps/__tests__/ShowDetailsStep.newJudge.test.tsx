/**
 * MYK9-3409: "Add new judge" saved the person but never put them on the show,
 * because the wizard looked the new id up in the people list from before the create.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';

const h = vi.hoisted(() => ({ addJudgeToShow: vi.fn() }));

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
      clubId: '',
      officials: { secretary: [], chairman: [], steward: [] },
      judgeIds: [],
      acceptCheckPayments: false,
      acceptCashPayments: false,
    },
    trials: [],
    cloneHydration: { status: 'idle', sourceShowId: null, sourceShowName: null },
    updateShowData: vi.fn(),
    addJudgeToShow: h.addJudgeToShow,
    removeJudgeFromShow: vi.fn(),
    judgeDetails: {},
  }),
}));
vi.mock('@/store/clubStore', () => {
  const useClubStore = Object.assign(
    vi.fn(() => ({
      clubs: [],
      loadClubs: vi.fn().mockResolvedValue(undefined),
      syncClubs: vi.fn(),
    })),
    { getState: () => ({ clubs: [] }) }
  );
  return { useClubStore };
});
vi.mock('@/store/userStore', () => ({
  // The list never gains the new judge: the handler in hand predates the reload.
  useUserStore: vi.fn(() => ({
    people: [],
    loadPeople: vi.fn().mockResolvedValue(undefined),
    loadUsers: vi.fn(),
  })),
}));
vi.mock('@/services/database/users', () => ({
  createUser: vi.fn().mockResolvedValue({ data: { id: 'new-id' }, error: null }),
  updateUser: vi.fn(),
}));
vi.mock('@/services/database/judges', () => ({
  createJudgeQualification: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/hooks/useUserClubIds', () => ({ useUserClubIds: () => null }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    userWithRoles: null,
    hasRole: (role: string) => role === UserRole.SECRETARY,
  }),
}));
vi.mock('../CloneFromShowCombobox', () => ({ CloneFromShowCombobox: () => null }));
vi.mock('../CloneStatusBanner', () => ({ CloneStatusBanner: () => null }));
vi.mock('@/features/maps/VenueAddressAutocomplete', () => ({
  VenueAddressAutocomplete: () => <div />,
}));
vi.mock('@/components/common/LazyComponents', () => ({ VenuePinMap: () => null }));
import { ShowDetailsStep } from '../ShowDetailsStep';

describe('ShowDetailsStep: adding a brand-new judge (MYK9-3409)', () => {
  it('puts the created judge on the show', async () => {
    render(<ShowDetailsStep part="officials" />);
    fireEvent.click(screen.getByRole('button', { name: /show judges/i }));
    fireEvent.click(await screen.findByText(/add new judge/i));
    fireEvent.change(screen.getByPlaceholderText('First name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByPlaceholderText('Last name'), { target: { value: 'Lee' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. 98234'), { target: { value: '55' } });
    fireEvent.change(screen.getByPlaceholderText('email@example.com'), {
      target: { value: 'dana@lee.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^add judge$/i }));

    await waitFor(() =>
      expect(h.addJudgeToShow).toHaveBeenCalledWith('new-id', {
        name: 'Dana Lee',
        email: 'dana@lee.com',
        phone: '',
      })
    );
  });
});
