import { describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { showFactory } from '@/test/utils/factories';
import { UserRole } from '@/types/auth-types';
import { RoleSidebar } from '../RoleSidebar';
import { buildUnifiedSidebarConfig } from '../unifiedSidebarConfig';
import type { RailShow, RailShowReason } from '../currentShow';

const LONG = 'Heartland Spring Nosework Trial';

const railShow = (id: string, name: string, reason: RailShowReason): RailShow => ({
  show: showFactory.build({ id, name, startDate: '2027-02-13', endDate: '2027-02-14' }),
  reason,
});

function renderRail(route: string, shows: RailShow[], variant: 'rail' | 'drawer' = 'rail') {
  const config = buildUnifiedSidebarConfig([UserRole.SECRETARY], undefined, shows);
  return render(<RoleSidebar config={config} variant={variant} />, { initialRoute: route });
}

const showsLink = () => screen.getByRole('link', { name: 'Shows' });
const nextLink = () =>
  screen.getByRole('link', {
    name: new RegExp(`^Next: Heartland Spring…, .*Feb 13.*\\. ${LONG}$`),
  });

describe('show shortcuts in the rail', () => {
  it('shows why, the shortened name and the date, and opens the show', () => {
    renderRail('/secretary/dashboard', [railShow('show-1', LONG, 'next')]);

    expect(nextLink()).toHaveTextContent(/^Next Heartland Spring… .*Feb 13/);
    expect(nextLink()).toHaveAttribute('href', '/shows/show-1');
  });

  it('gives the full name in a tooltip on keyboard focus', async () => {
    const user = userEvent.setup();
    renderRail('/secretary/dashboard', [railShow('show-1', LONG, 'next')]);

    await user.tab();
    await user.tab();

    expect(nextLink()).toHaveFocus();
    expect(await screen.findByText(new RegExp(`${LONG}\\. Next`))).toBeInTheDocument();
  });

  it('puts today above the pinned shows, under one Pinned heading', () => {
    renderRail('/secretary/dashboard', [
      railShow('show-1', 'Fixture', 'today'),
      railShow('show-2', 'Fall Classic', 'pinned'),
    ]);

    const links = screen.getAllByRole('link');
    const today = screen.getByRole('link', { name: /^Today: Fixture, .*Feb 13/ });
    const pinned = screen.getByRole('link', { name: /^Fall Classic, .*Feb 13.*\. Pinned$/ });
    expect(links.indexOf(today)).toBeLessThan(links.indexOf(pinned));
    expect(screen.getByText('Pinned')).toBeInTheDocument();
  });

  it.each(['/shows/show-1', '/shows/show-1/results'])(
    'is the current page on %s while Shows is not',
    route => {
      renderRail(route, [railShow('show-1', LONG, 'next')]);

      expect(nextLink()).toHaveAttribute('aria-current', 'page');
      expect(showsLink()).not.toHaveAttribute('aria-current');
    }
  );

  it('leaves Shows current on a show that is not listed', () => {
    renderRail('/shows/other-show', [railShow('show-1', LONG, 'next')]);

    expect(showsLink()).toHaveAttribute('aria-current', 'page');
    expect(nextLink()).not.toHaveAttribute('aria-current');
  });

  it('adds nothing when there is no show to list', () => {
    renderRail('/secretary/dashboard', []);

    expect(screen.queryByRole('link', { name: /Heartland/ })).not.toBeInTheDocument();
  });

  it('names the show and why in the mobile drawer, with no section heading', () => {
    renderRail('/shows/show-1', [railShow('show-1', LONG, 'next')], 'drawer');

    const link = screen.getByRole('link', { name: LONG });
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link).toHaveTextContent(/Next · /);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });
});
