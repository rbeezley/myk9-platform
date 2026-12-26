import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { TourReplayRow } from '../TourReplayRow';
import { useWelcomeTourStore } from '../welcomeTourStore';

const harness = vi.hoisted(() => ({ canOperate: true, navigate: vi.fn() }));
vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => harness.navigate,
}));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canOperate: harness.canOperate }),
}));

describe('TourReplayRow', () => {
  beforeEach(() => {
    harness.canOperate = true;
    harness.navigate.mockReset();
    useWelcomeTourStore.getState().end();
  });

  it('closes Help, goes to Show Desk and starts the tour', () => {
    useAskQPanelStore.getState().open();
    render(<TourReplayRow showId="show-1" />);
    fireEvent.click(screen.getByRole('button', { name: /Show me around/ }));

    expect(harness.navigate).toHaveBeenCalledWith('/shows/show-1', { replace: true });
    expect(useAskQPanelStore.getState().isOpen).toBe(false);
    expect(useWelcomeTourStore.getState()).toMatchObject({
      phase: 'tour',
      step: 0,
      showId: 'show-1',
    });
  });

  it('is not offered to anyone but the secretary', () => {
    harness.canOperate = false;
    render(<TourReplayRow showId="show-1" />);
    expect(screen.queryByRole('button', { name: /Show me around/ })).not.toBeInTheDocument();
  });
});
