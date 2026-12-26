import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { TourReplayRow, workbenchShowId } from '../TourReplayRow';
import { useWelcomeTourStore } from '../welcomeTourStore';

const harness = vi.hoisted(() => ({ canOperate: true, navigate: vi.fn(), pathname: '' }));
vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => harness.navigate,
  useLocation: () => ({ pathname: harness.pathname }),
}));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canOperate: harness.canOperate }),
}));

describe('TourReplayRow', () => {
  beforeEach(() => {
    harness.canOperate = true;
    harness.pathname = '/shows/show-1/reports';
    harness.navigate.mockReset();
    useWelcomeTourStore.getState().end();
  });

  it('closes Help, goes to Show Desk and starts the tour', () => {
    useAskQPanelStore.getState().open();
    render(<TourReplayRow />);
    fireEvent.click(screen.getByRole('button', { name: /Show me around/ }));

    expect(harness.navigate).toHaveBeenCalledWith('/shows/show-1', { replace: true });
    expect(useAskQPanelStore.getState().isOpen).toBe(false);
    expect(useWelcomeTourStore.getState()).toMatchObject({
      phase: 'tour',
      step: 0,
      showId: 'show-1',
    });
  });

  it('stays put when already on Show Desk', () => {
    harness.pathname = '/shows/show-1';
    render(<TourReplayRow />);
    fireEvent.click(screen.getByRole('button', { name: /Show me around/ }));
    expect(harness.navigate).not.toHaveBeenCalled();
  });

  it.each([
    ['/shows/show-1', 'show-1'],
    ['/shows/show-1/entries/', 'show-1'],
    ['/shows/show-1/register', null],
    ['/shows/show-1/trials/t1', null],
    ['/shows/browse', null],
    ['/shows/new', null],
    ['/at-show/show-1', null],
  ])('%s is the workbench of %s', (pathname, showId) => {
    expect(workbenchShowId(pathname)).toBe(showId);
  });

  it('is not offered to anyone but the secretary', () => {
    harness.canOperate = false;
    render(<TourReplayRow />);
    expect(screen.queryByRole('button', { name: /Show me around/ })).not.toBeInTheDocument();
  });
});
