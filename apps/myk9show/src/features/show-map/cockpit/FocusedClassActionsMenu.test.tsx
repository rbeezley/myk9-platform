import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TrialSecretaryAccessProvider } from '@/features/actions/TrialSecretaryAccessContext';
import { render } from '@/test/utils/testUtils';

import { getCockpitPaperScoringHref, getShowHomeHref } from './cockpitRoutes';
import { FocusedClassActionsMenu } from './FocusedClassActionsMenu';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/features/show-workbench/workbenchAnnouncementPost', () => ({
  useWorkbenchAnnouncementPost: () => ({ postAnnouncement: vi.fn() }),
}));

const runOrder = {
  onAutoSort: vi.fn(),
  isAutoSorting: false,
  onPlaceEntry: vi.fn(),
  lastChange: null,
  onUndo: vi.fn(),
};

function renderMenu(
  overrides: Partial<React.ComponentProps<typeof FocusedClassActionsMenu>> = {},
  secretaryOnlyReason?: string
) {
  const editClass = { disabled: false, onSelect: vi.fn() };
  const view = render(
    <TrialSecretaryAccessProvider reason={secretaryOnlyReason}>
      <FocusedClassActionsMenu
        showId="show-1"
        classId="class-1"
        className="Container Novice"
        canManageShow
        offerDelay
        delayMinutes={45}
        runOrder={runOrder}
        runOrderEntryCount={8}
        editClass={editClass}
        {...overrides}
      />
    </TrialSecretaryAccessProvider>
  );
  return { ...view, editClass };
}

async function openMenu(user: ReturnType<typeof renderMenu>['user']) {
  await user.click(screen.getByRole('button', { name: 'Actions for Container Novice' }));
  await screen.findByRole('menuitem', { name: 'Edit class' });
}

const itemNames = () => screen.getAllByRole('menuitem').map(item => item.textContent?.trim());

describe('FocusedClassActionsMenu (MYK9-1796)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists every action for a manager of a class that has not started', async () => {
    const { user } = renderMenu();
    await openMenu(user);

    expect(itemNames()).toEqual([
      'Edit class',
      'Score this class',
      'Announce a delay',
      'Auto-sort run order',
    ]);
    // MYK9-2119: a class is run here, so the menu offers no door to the class page.
    expect(itemNames()).not.toContain('View entries and results');
  });

  it('every menu row keeps the 44px touch floor (MYK9-3107)', async () => {
    const { user } = renderMenu();
    await openMenu(user);

    for (const item of screen.getAllByRole('menuitem')) {
      expect(item.className).toContain('min-h-11');
    }
  });

  it('Score this class links to the paper scoring route the step bar opens, returning to this class', async () => {
    const { user } = renderMenu();
    await openMenu(user);

    const returnTo = getShowHomeHref({
      showId: 'show-1',
      state: { statuses: [], focusedClassId: 'class-1' },
    });
    expect(screen.getByRole('menuitem', { name: 'Score this class' })).toHaveAttribute(
      'href',
      getCockpitPaperScoringHref({ classId: 'class-1', returnTo })
    );
  });

  it('keeps status, expected start and actual start out of the menu: they are inline fields', async () => {
    const { user } = renderMenu();
    await openMenu(user);

    expect(itemNames()).not.toContain('Change class status');
    expect(itemNames()).not.toContain('Set expected start');
    expect(itemNames()).not.toContain('Set actual start');
  });

  it('shows Score this class disabled, with the reason, for a manager who cannot operate the show', async () => {
    const { user } = renderMenu({}, 'Only the trial secretary can score.');
    await openMenu(user);

    const item = screen.getByRole('menuitem', { name: 'Score this class' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).not.toHaveAttribute('href');
  });

  it('drops Announce a delay when the panel offers none (started, on time or early)', async () => {
    const { user } = renderMenu({ offerDelay: false });
    await openMenu(user);

    expect(itemNames()).not.toContain('Announce a delay');
    expect(itemNames()).toContain('Score this class');
  });

  it.each([0, 1])('drops the run-order items for a class with %i entries', async count => {
    const { user } = renderMenu({ runOrderEntryCount: count });
    await openMenu(user);

    expect(itemNames()).not.toContain('Auto-sort run order');
  });

  it('gives a viewer who cannot manage the show no menu and no link to the class page', () => {
    renderMenu({ canManageShow: false });

    expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'View entries and results' })).toBeNull();
  });

  it('Edit class calls the existing handler, and Place by hand is gone (MYK9-1872)', async () => {
    const { user, editClass } = renderMenu();

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Edit class' }));
    expect(editClass.onSelect).toHaveBeenCalledTimes(1);

    await openMenu(user);
    expect(itemNames()).not.toContain('Place by hand');
  });

  it('locks Edit class while another class edit is resolving', async () => {
    const { user } = renderMenu({ editClass: { disabled: true, onSelect: vi.fn() } });
    await openMenu(user);

    expect(screen.getByRole('menuitem', { name: 'Edit class' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('Announce a delay opens the delay script on this class', async () => {
    const { user } = renderMenu();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Announce a delay' }));

    const dialog = await screen.findByRole('dialog', { name: 'Announce the delay' });
    expect(within(dialog).getByLabelText('Affected class')).toHaveValue('Container Novice');
    expect(within(dialog).getByLabelText('Delay minutes')).toHaveValue('45');
  });
});
