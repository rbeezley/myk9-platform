/**
 * MYK9-3755: a failed rules fetch must stop an add-classes save before anything is written.
 * buildRuleMap is real here.
 */
import type { ReactNode } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useWizardStore } from '@/store/wizardStore';
import { notifications } from '@/lib/notifications';
import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { useShowCreationWizardActions } from '../useShowCreationWizardActions';

const createWizardClassesMock = vi.hoisted(() => vi.fn());

vi.mock('../createWizardClasses', () => ({ createWizardClasses: createWizardClassesMock }));
vi.mock('@/services/sportTemplateService', () => ({
  fetchClassRulesForTemplate: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
  fetchAllSportTemplatesWithRules: vi.fn().mockResolvedValue([]),
}));
vi.mock('../saveWizardShowJudges', () => ({
  saveWizardShowJudges: vi.fn().mockResolvedValue(true),
  wizardEditJudgeBaseline: () => [],
}));
vi.mock('../grantShowOfficials', () => ({
  grantShowOfficials: vi.fn().mockResolvedValue({ deferredOffline: 0 }),
  officialsDeferredOfflineMessage: () => '',
}));
vi.mock('@/lib/notifications', () => ({
  notifications: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const show = { id: 'show-1', name: 'Heartland', organization: 'AKC' };
vi.mock('@/store/showStore', () => ({
  useShowStore: Object.assign(
    () => ({
      addShow: vi.fn(),
      updateShow: vi
        .fn()
        .mockResolvedValue({ id: 'show-1', name: 'Heartland', organization: 'AKC' }),
      deleteShowCascading: vi.fn(),
    }),
    { setState: vi.fn() }
  ),
}));
vi.mock('@/store/clubStore', () => ({ useClubStore: () => ({ clubs: [] }) }));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: () => ({
    addTrial: vi.fn(),
    trials: [{ id: 'trial-1', showId: 'show-1' }],
    loadTrialClasses: vi.fn().mockResolvedValue(undefined),
  }),
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: () => ({ classes: [] }) }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useNetworkStatus: () => ({ isOnline: false }) }));
vi.mock('@/hooks/useReplicationSyncActions', () => ({
  // Offline: sync is a no-op, so nothing but our invalidation can refresh the page.
  useReplicationSyncActions: () => ({ triggerSync: vi.fn().mockResolvedValue(undefined) }),
}));

const trialView = createWizardTrialView(
  [{ id: 'trial-1', nameOverride: 'Sat', trialDate: '' }],
  []
);

beforeEach(() => {
  createWizardClassesMock.mockReset();
  useWizardStore.setState({
    show: { ...useWizardStore.getState().show, ...show } as never,
    trials: [
      {
        id: 'trial-1',
        trialDate: '2026-10-10',
        startTimeDraft: '08:00 AM',
        eventNumber: '',
        trialType: 'scent_work',
        classes: [
          {
            templateId: 't1',
            customizations: {
              className: 'Container Novice A',
              element: 'Container',
              level: 'Novice',
              section: 'A',
            },
          },
        ],
      },
    ] as never,
  });
});

describe('add-classes save when the sport rules fail to load (MYK9-3755)', () => {
  it('saves no class and tells the secretary why', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    );
    const { result } = renderHook(
      () =>
        useShowCreationWizardActions({
          editMode: { showId: 'show-1', mode: 'add-classes' },
          trialView,
          setIsLoading: vi.fn(),
        }),
      { wrapper }
    );

    await act(async () => {
      await result.current.handleCreateShow();
    });

    expect(createWizardClassesMock).not.toHaveBeenCalled();
    expect(notifications.error).toHaveBeenCalledWith("Couldn't save your changes", {
      description: expect.stringContaining('rulebook settings for Container Novice A'),
    });
  });
});
