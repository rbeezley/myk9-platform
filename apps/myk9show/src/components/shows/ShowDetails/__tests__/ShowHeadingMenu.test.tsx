import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';
import { getAddTrialsHref } from '@/pages/secretary/ShowCreationWizard/addTrialsHref';
import { getShowPreviewHref } from '@/components/shows/showPreviewRoutes';

const scope = { canManage: true, canOperate: true };
const change = {
  transitions: [{ label: 'Publish show to exhibitors', next: 'published' }] as {
    label: string;
    next: string;
  }[],
  canPublish: true,
  online: true,
  isPending: false,
  blockers: { state: 'ready', blockers: [] } as { state: string; blockers: unknown[] },
};
const handleTransition = vi.fn();
const hideConfirm = { open: false, onCancel: vi.fn(), onConfirm: vi.fn() };
const refreshBlockers = vi.fn();
const openPublishedPremium = vi.fn();
const toastError = vi.fn();

vi.mock('sonner', () => ({ toast: { error: (...args: unknown[]) => toastError(...args) } }));
vi.mock('@/hooks/useShowManageScope', () => ({ useShowManageScope: () => scope }));
vi.mock('@/components/shows/useShowStatusChange', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/shows/useShowStatusChange')>()),
  useShowStatusChange: () => ({ ...change, handleTransition, refreshBlockers, hideConfirm }),
}));
vi.mock('@/features/premium/usePublishInfo', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/premium/usePublishInfo')>()),
  openPublishedPremium: (showId: string) => openPublishedPremium(showId),
}));

import { ShowHeadingMenu } from '../ShowHeadingMenu';

const show = {
  id: 's1',
  name: 'Spring Scent Trial',
  status: 'draft',
  clubId: 'c1',
  // Long past, so the show has started and Close the show is offered.
  startDate: '2026-01-10',
  endDate: '2026-01-11',
} as unknown as Show;

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

async function openMenu(props: Partial<Show> = {}, onEditShow = vi.fn()) {
  const view = render(
    <>
      <ShowHeadingMenu show={{ ...show, ...props }} onEditShow={onEditShow} />
      <Where />
    </>,
    { initialRoute: '/shows/s1' }
  );
  await view.user.click(
    screen.getByRole('button', { name: 'Show actions for Spring Scent Trial' })
  );
  await screen.findByRole('menu');
  return view;
}

const ownLinkShow: Partial<Show> = {
  publishesOwnPremium: true,
  ownPremiumLink: 'https://club.example/premium.pdf',
};

const itemNames = () => screen.getAllByRole('menuitem').map(item => item.textContent?.trim());

describe('ShowHeadingMenu (MYK9-3284)', () => {
  beforeEach(() => {
    scope.canManage = true;
    scope.canOperate = true;
    change.transitions = [{ label: 'Publish show to exhibitors', next: 'published' }];
    change.online = true;
    change.blockers = { state: 'ready', blockers: [] };
    handleTransition.mockReset();
    openPublishedPremium.mockReset();
    toastError.mockReset();
    vi.restoreAllMocks();
  });

  it('shows no menu to a viewer who cannot manage the show', () => {
    scope.canManage = false;
    render(<ShowHeadingMenu show={show} onEditShow={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Show actions/ })).not.toBeInTheDocument();
  });

  it('lists the show items in order, with the Show tools wording, and no Delete', async () => {
    await openMenu();
    expect(itemNames()).toEqual([
      'Edit show details',
      'Add trial',
      'Preview as exhibitor',
      'Publish show',
      'Close the show',
    ]);
    expect(screen.queryByRole('menuitem', { name: /Delete/ })).not.toBeInTheDocument();
  });

  it('Edit show details opens the show edit panel', async () => {
    const onEditShow = vi.fn();
    const { user } = await openMenu({}, onEditShow);
    await user.click(screen.getByRole('menuitem', { name: 'Edit show details' }));
    expect(onEditShow).toHaveBeenCalledTimes(1);
  });

  it('Add trial and Close the show go where the Show tools rows go', async () => {
    const first = await openMenu();
    await first.user.click(screen.getByRole('menuitem', { name: 'Add trial' }));
    expect(screen.getByTestId('where')).toHaveTextContent(getAddTrialsHref('s1'));
    first.unmount();

    const second = await openMenu();
    await second.user.click(screen.getByRole('menuitem', { name: 'Close the show' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/shows/s1/results?step=close');
  });

  it('Preview as exhibitor returns to Show Desk', async () => {
    const { user } = await openMenu();
    await user.click(screen.getByRole('menuitem', { name: 'Preview as exhibitor' }));
    expect(screen.getByTestId('where')).toHaveTextContent(getShowPreviewHref('s1', '/shows/s1'));
  });

  it('publishes through the status line change, and hides a published show', async () => {
    const { user, unmount } = await openMenu();
    await user.click(screen.getByRole('menuitem', { name: 'Publish show' }));
    expect(handleTransition).toHaveBeenCalledWith('published');
    unmount();

    change.transitions = [{ label: 'Move to Draft', next: 'draft' }];
    const second = await openMenu({ status: 'published' });
    await second.user.click(screen.getByRole('menuitem', { name: 'Hide show from exhibitors' }));
    expect(handleTransition).toHaveBeenCalledWith('draft');
  });

  it('mounts the question asked before hiding, the only place Hide is offered (MYK9-3498)', async () => {
    hideConfirm.open = true;
    const { user } = render(<ShowHeadingMenu show={show} onEditShow={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Hide show' }));
    expect(hideConfirm.onConfirm).toHaveBeenCalled();
    hideConfirm.open = false;
  });

  it('holds Publish back offline, as the status line does', async () => {
    change.online = false;
    await openMenu();
    expect(screen.getByRole('menuitem', { name: 'Reconnect to publish.' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('offers the premium only once one is published, and opens it', async () => {
    openPublishedPremium.mockResolvedValue(true);
    const { user } = await openMenu({
      publishedPremiumPath: 's1/v1.pdf',
      publishedPremiumAt: '2026-01-01T00:00:00Z',
    });
    await user.click(screen.getByRole('menuitem', { name: 'Download premium (PDF)' }));
    expect(openPublishedPremium).toHaveBeenCalledWith('s1');
  });

  it("opens the club's own premium link in a new tab, with no false failure", async () => {
    const tab = { opener: {} as unknown };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as Window);
    const { user } = await openMenu(ownLinkShow);
    await user.click(screen.getByRole('menuitem', { name: 'Download premium (PDF)' }));
    expect(open).toHaveBeenCalledWith('https://club.example/premium.pdf', '_blank');
    expect(tab.opener).toBeNull();
    expect(toastError).not.toHaveBeenCalled();
  });

  it('says so when the pop-up for the own premium link is blocked', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const { user } = await openMenu(ownLinkShow);
    await user.click(screen.getByRole('menuitem', { name: 'Download premium (PDF)' }));
    expect(toastError).toHaveBeenCalledWith(
      'The premium could not be opened. Allow pop-ups for this site, or try again.'
    );
  });

  it('says so when the published premium cannot be opened', async () => {
    openPublishedPremium.mockResolvedValue(false);
    const { user } = await openMenu({
      publishedPremiumPath: 's1/v1.pdf',
      publishedPremiumAt: '2026-01-01T00:00:00Z',
    });
    await user.click(screen.getByRole('menuitem', { name: 'Download premium (PDF)' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
  });

  it('hides Close the show before the show has started or once it is closed', async () => {
    const { unmount } = await openMenu({ status: 'completed' });
    expect(screen.queryByRole('menuitem', { name: 'Close the show' })).not.toBeInTheDocument();
    unmount();
    await openMenu({ startDate: '2099-01-01', endDate: '2099-01-02' });
    expect(screen.queryByRole('menuitem', { name: 'Close the show' })).not.toBeInTheDocument();
  });
});
