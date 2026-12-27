import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ShowEditTab } from '@/components/shows/showEditRoutes';
import { render, screen, waitFor } from '@/test/utils/testUtils';

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ hasRole: () => false }),
}));
vi.mock('@/features/judges/canWriteJudgeQualifications', () => ({
  useCanWriteJudgeQualifications: () => false,
}));
vi.mock('@/components/shows/wizard/steps/useShowDetailsStepActions', () => ({
  useShowDetailsStepActions: () => ({ handleCreateNewJudge: vi.fn() }),
}));
vi.mock('@/store/templateStore', () => ({ useTemplateStore: () => ({ templates: [] }) }));
vi.mock('@/store/clubStore', () => ({
  useClubStore: () => ({ clubs: [{ id: 'c1' }], loadClubs: vi.fn() }),
}));
vi.mock('@/store/userStore', () => ({
  useUserStore: () => ({ people: [{ id: 'p1' }], loadUsers: vi.fn() }),
}));
vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: () => ({ data: [], isSuccess: true }),
}));
vi.mock('../ShowEditBasicInfoTab', () => ({ ShowEditBasicInfoTab: () => null }));
vi.mock('../ShowEditFeesTab', () => ({ ShowEditFeesTab: () => null }));
vi.mock('../ShowOfficialsEditor', () => ({ ShowOfficialsEditor: () => null }));
vi.mock('../ShowEditWaitlistTab', () => ({ ShowEditWaitlistTab: () => null }));
// The Premium and Venue tabs are the REAL ones; only what they read from outside is stubbed.
vi.mock('../ShowEditVenueDetailsCard', () => ({ ShowEditVenueDetailsCard: () => null }));
vi.mock('@/features/premium/stylePicker/ShowStyleControl', () => ({
  ShowStyleControl: () => null,
}));
vi.mock('@/features/premium/stylePicker/useShowStyle', () => ({
  useShowStyle: () => 'monogram',
}));
vi.mock('@/features/premium/PremiumContentEditor', () => ({ PremiumContentEditor: () => null }));
vi.mock('@/features/experience/usePublishedExperienceContent', () => ({
  usePublishedExperienceContent: () => ({ data: null, isLoading: false }),
}));
vi.mock('@/features/premium/usePremiumFacts', () => ({
  usePremiumFacts: () => ({ isLoading: false }),
}));
vi.mock('@/features/premium/useReplicatedAccentColor', () => ({
  useReplicatedAccentColor: () => ({ accentColor: null, isLoading: false }),
}));
vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({ data: undefined }),
}));
vi.mock('@/components/shows/ShowDetails/ShowSettingsCards', () => ({
  ShowSettingsCards: () => null,
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: (select: (state: unknown) => unknown) =>
    select({ shows: [{ id: 'show-1' }], updateShow: vi.fn() }),
}));
vi.mock('@/hooks/queries/useShowSettingsDatabase', () => ({
  useShowSettings: () => ({ data: undefined, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/hooks/mutations/useShowSettingsMutations', () => ({
  useUpdateShowCheckin: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateShowResultsPrivacy: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { EditPanelContext, type EditPanelContextValue } from '../useEditPanel';
import { ShowEditForm } from '../ShowEditForm';

function Harness() {
  const [tab, setTab] = useState<ShowEditTab>('premium');
  const value = {
    data: { id: 'show-1', organization: 'AKC', assignedJudges: [], trials: [] },
    form: { setValue: vi.fn() },
  } as unknown as EditPanelContextValue;
  return (
    <EditPanelContext.Provider value={value}>
      <ShowEditForm activeTab={tab} onTabChange={setTab} />
    </EditPanelContext.Provider>
  );
}

describe('Premium tab pointer to the own-premium switch (MYK9-3654)', () => {
  const original = Element.prototype.scrollIntoView;
  afterEach(() => {
    Element.prototype.scrollIntoView = original;
  });

  it('moves to Venue & policies and lands on the switch row', async () => {
    // jsdom has no scrollIntoView; the scroll-to-focus hook calls it when nothing scrolls.
    Element.prototype.scrollIntoView = vi.fn();
    const { user } = render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Show me the switch' }));

    const ownPremium = await screen.findByRole('switch', {
      name: 'We publish our own premium list',
    });
    await waitFor(() =>
      expect(ownPremium.closest('#show-uses-row-publishesOwnPremium')).toHaveFocus()
    );
  });
});
