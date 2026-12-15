import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { ClubWaiversCard, NO_WAIVER_TICKED_TEXT } from '../ClubWaiversCard';

const rpc = vi.hoisted(() => vi.fn());
const network = vi.hoisted(() => ({ online: true }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => network.online }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc,
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

function row(overrides: Record<string, unknown> = {}) {
  return {
    waiver_id: 'w1',
    retired: false,
    required_here: false,
    version_id: 'v3',
    version: 3,
    title: 'Release of liability',
    body: 'Version three text.',
    changed_at: '2026-12-02T15:00:00Z',
    changed_by_name: 'Laura M',
    open_shows: ['Topeka Scent Work Trial', 'Topeka Winter Trial'],
    entries_on_current_version: 41,
    ...overrides,
  };
}

let library: Record<string, unknown>;

function answer(name: string) {
  if (name === 'get_club_waiver_library') return { data: library, error: null };
  if (name === 'save_club_waiver')
    return { data: { waiver_id: 'w1', version: 4, created_new_version: true }, error: null };
  return { data: 1, error: null };
}

describe('ClubWaiversCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    network.online = true;
    library = {
      available: true,
      club_id: 'club-1',
      can_edit_library: true,
      waivers: [row(), row({ waiver_id: 'w2', title: 'Old rules', retired: true, version: 1 })],
    };
    rpc.mockImplementation(async (name: string) => answer(name));
  });

  it('stays hidden until club waivers are available', async () => {
    library = { ...library, available: false };
    const { container } = render(<ClubWaiversCard showId="show-1" />);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('get_club_waiver_library', { p_show_id: 'show-1' })
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('is off by default; turning it on lists the library and asks for a pick', async () => {
    render(<ClubWaiversCard showId="show-1" />);
    const toggle = await screen.findByRole('switch', { name: 'Require club waivers' });
    expect(toggle).not.toBeChecked();
    expect(screen.queryByText('Release of liability')).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(screen.getByText(NO_WAIVER_TICKED_TEXT)).toBeInTheDocument();
    expect(screen.getByText('Changed Dec 2 by Laura M. Required at 2 open shows.')).toBeVisible();
    // The retired waiver is hidden behind "Show retired".
    expect(screen.queryByText('Old rules')).not.toBeInTheDocument();
    expect(screen.getByText(/1 retired waiver is hidden/)).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalledWith('set_show_waivers', expect.anything());
  });

  it('saves a pick right away', async () => {
    render(<ClubWaiversCard showId="show-1" />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Require club waivers' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Release of liability/ }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_show_waivers', {
        p_show_id: 'show-1',
        p_waiver_ids: ['w1'],
      })
    );
  });

  it('turning it off clears every pick', async () => {
    library = { ...library, waivers: [row({ required_here: true })] };
    render(<ClubWaiversCard showId="show-1" />);
    const toggle = await screen.findByRole('switch', { name: 'Require club waivers' });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_show_waivers', {
        p_show_id: 'show-1',
        p_waiver_ids: [],
      })
    );
  });

  it('an edit warns with the approved wording and saves the next version', async () => {
    library = { ...library, waivers: [row({ required_here: true })] };
    render(<ClubWaiversCard showId="show-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Release of liability' }));
    const editor = screen.getByRole('group', { name: 'Edit Release of liability' });
    expect(
      within(editor).getByText(
        'Saving changes what new entrants see at both open shows that require this waiver (Topeka Scent Work Trial, Topeka Winter Trial). 41 existing entries will continue to have only version 3 on file. They will not be asked to accept version 4.'
      )
    ).toBeInTheDocument();
    const save = within(editor).getByRole('button', { name: 'Save as version 4' });
    // Nothing changed yet: nothing to save.
    expect(save).toBeDisabled();
    const text = within(editor).getByLabelText('Text exhibitors read');
    await userEvent.clear(text);
    await userEvent.type(text, 'Version four text.');
    await userEvent.click(save);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('save_club_waiver', {
        p_club_id: 'club-1',
        p_waiver_id: 'w1',
        p_title: 'Release of liability',
        p_body: 'Version four text.',
      })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('group', { name: 'Edit Release of liability' })
      ).not.toBeInTheDocument()
    );
  });

  it('a show manager who cannot edit the library can still pick, but not edit or add', async () => {
    library = { ...library, can_edit_library: false, waivers: [row({ required_here: true })] };
    render(<ClubWaiversCard showId="show-1" />);
    await screen.findByRole('checkbox', { name: /Release of liability/ });
    expect(
      screen.queryByRole('button', { name: 'Edit Release of liability' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a waiver' })).not.toBeInTheDocument();
  });

  it('offline, nothing can be changed', async () => {
    network.online = false;
    library = { ...library, waivers: [row({ required_here: true })] };
    render(<ClubWaiversCard showId="show-1" />);
    expect(
      await screen.findByText('Changing club waivers needs a connection.')
    ).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Require club waivers' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Add a waiver' })).toBeDisabled();
  });
});
