import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePageEditTargetStore } from '@/features/actions/pageEditTarget';
import { useEntryManagementHeaderActions } from '../useEntryManagementHeaderActions';

vi.mock('@/features/waiting-for-you/useWaitlistWaiting', () => ({
  useWaitlistWaiting: () => ({ count: 0, runOut: [] }),
}));

describe('useEntryManagementHeaderActions', () => {
  beforeEach(() => {
    usePageEditTargetStore.setState({ showTools: null, showToolsOwner: null, exports: [] });
  });

  it('puts no count on the Show tools button, and keeps each list badge inside the menu', () => {
    renderHook(() =>
      useEntryManagementHeaderActions({
        showId: 'show-1',
        canManage: true,
        counts: { pulls: 2, moveUps: 3, registrationNeeded: 1 },
        exportEnabled: false,
        onExport: vi.fn(),
      })
    );

    const registered = usePageEditTargetStore.getState().showTools;
    expect(registered?.attention).toEqual({ count: 0, tone: 'routine', incomplete: false });
    expect(registered?.tools.some(tool => tool.attentionLabel !== undefined)).toBe(true);
  });
});
