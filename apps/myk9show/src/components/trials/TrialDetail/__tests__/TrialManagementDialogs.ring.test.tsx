/**
 * MYK9-3294 (Codex on #5544): Edit class from Trial Details opens the SIMPLE editor, so the ring
 * must ride the hand-built projection and the simple form to reach the save. Real projection,
 * real dialogs, real panel.
 */
import React from 'react';
import { act, createTestQueryClient, render, screen, waitFor } from '@/test/utils/testUtils';
import { describe, it, expect, vi } from 'vitest';
import {
  TrialManagementDialogs,
  type TrialManagementDialogsHandle,
} from '../TrialManagementDialogs';
import { toTrialDetailClass } from '@/pages/trialDetailClassProjection';
import type { TrialWithClasses } from '@/hooks/useTrialDetailData';
import type { Show } from '@/types/show-types';
import type { QueryClient } from '@tanstack/react-query';
import type { SyncableClassData } from '@/store/class-store-types';

const updateClass = vi.hoisted(() => vi.fn());
const appClient = vi.hoisted(() => ({ current: undefined as QueryClient | undefined }));
vi.mock('@/lib/queryClient', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/queryClient')>()),
  get queryClient() {
    return appClient.current!;
  },
}));
vi.mock('@/hooks/useConnectionHint', () => ({ useConnectionHint: () => undefined }));
vi.mock('@/services/replication/refreshClassScopes', () => ({
  refreshClassScopes: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: () => ({ updateClass }) }));
vi.mock('@/store/trialStore', () => {
  const state = { trials: [], updateTrial: vi.fn(), loadTrialClasses: vi.fn() };
  return { useTrialStore: Object.assign(() => state, { getState: () => state }) };
});
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/services/database/judges', () => ({ upsertClassJudgeAssignment: vi.fn() }));
vi.mock('@/store/showStore', () => ({ useShowStore: () => ({ shows: [] }) }));
vi.mock('@/store/userStore', () => ({ useUserStore: () => ({ people: [] }) }));
vi.mock('@/hooks/useClassRequirements', () => ({
  useClassRequirements: () => ({ autoFill: undefined }),
}));

const baseClass = {
  id: 'c1',
  trialId: 't1',
  element: 'Container',
  level: 'Novice',
  section: 'A',
  status: 'Scheduled',
  judge: 'J',
  judgeId: 'j1',
  startTime: '2026-05-09T09:00:00',
  maxEntries: 12,
  allowsWaitlist: false,
};

function openEditor(classData: Record<string, unknown>) {
  const ref = React.createRef<TrialManagementDialogsHandle>();
  const utils = render(
    <TrialManagementDialogs
      ref={ref}
      currentTrial={
        {
          id: 't1',
          name: 'T',
          trialNumber: '1',
          trialDate: '2026-05-09',
          showId: 's1',
          classes: [],
        } as unknown as TrialWithClasses
      }
      parentShow={{ id: 's1', organization: 'AKC' } as Show}
    />,
    {
      initialRoute: '/shows/s1/trials/t1',
      queryClient: (appClient.current = createTestQueryClient()),
    }
  );
  act(() =>
    ref.current?.openEditClass(toTrialDetailClass(classData as unknown as SyncableClassData, 3))
  );
  return utils;
}

describe('Trial Details Edit class: ring (MYK9-3294)', () => {
  it('shows the posted ring and saves the change', async () => {
    updateClass.mockReset();
    updateClass.mockResolvedValue(undefined);
    const { user } = openEditor({ ...baseClass, ring: 'Ring 1' });

    const field = await screen.findByLabelText(/^Ring/);
    expect(field).toHaveValue('Ring 1');
    await user.clear(field);
    await user.type(field, 'Gym');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(updateClass).toHaveBeenCalled());
    expect(updateClass.mock.calls[0]![1]).toMatchObject({ ring: 'Gym' });
  });

  it('hides the field when the class was read without its ring', async () => {
    openEditor(baseClass);
    expect(await screen.findByLabelText(/Entry limit/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Ring/)).not.toBeInTheDocument();
  });
});
