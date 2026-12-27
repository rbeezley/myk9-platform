import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ShowEditTab } from '@/components/shows/showEditRoutes';
import { OwnPremiumPointer } from '../OwnPremiumPointer';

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
vi.mock('../ShowEditPremiumTab', () => ({
  ShowEditPremiumTab: ({ onGoToOwnPremium }: { onGoToOwnPremium: () => void }) => (
    <OwnPremiumPointer onGoToSwitch={onGoToOwnPremium} />
  ),
}));
// Stands in for the venue tab: the row carries the id the real switch row renders.
vi.mock('../ShowEditVenueTab', () => ({
  ShowEditVenueTab: ({ isActive }: { isActive: boolean }) =>
    isActive ? (
      <div id="show-uses-row-publishesOwnPremium" tabIndex={-1}>
        own premium row
      </div>
    ) : null,
}));

import { EditPanelContext, type EditPanelContextValue } from '../useEditPanel';
import { ShowEditForm } from '../ShowEditForm';

function Harness() {
  const [tab, setTab] = useState<ShowEditTab>('premium');
  const value = {
    data: { id: 'show-1', organization: 'AKC', assignedJudges: [] },
    form: { setValue: vi.fn() },
  } as unknown as EditPanelContextValue;
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <EditPanelContext.Provider value={value}>
          <ShowEditForm activeTab={tab} onTabChange={setTab} />
        </EditPanelContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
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
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Show me the switch' }));

    await waitFor(() => expect(screen.getByText('own premium row')).toHaveFocus());
  });
});
