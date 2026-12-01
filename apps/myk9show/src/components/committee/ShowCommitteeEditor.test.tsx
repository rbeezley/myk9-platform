/**
 * MYK9-2064: a secretary changes the Event Committee for one show without changing the club's
 * list. The service is a small in-memory backend that applies the REAL fallback rule of
 * get_show_committee: the show's own rows when it has any, else the club's list.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { ShowCommitteeEditor } from './ShowCommitteeEditor';
import type { CommitteeDraft } from '@/components/panels/edit/personnelDraft';
import * as committeeService from '@/services/database/club-memberships/committee';

const backend = vi.hoisted(() => ({
  club: [] as string[],
  own: [] as Array<{ id: string; personId: null; name: string; sortOrder: number }>,
  readFails: false,
}));

vi.mock('@/services/database/club-memberships/committee', () => ({
  getCommittee: vi.fn(() => Promise.resolve(backend.own.map(m => ({ ...m })))),
  // The RPC rule: own rows replace the club's; null is a failed read.
  fetchShowCommittee: vi.fn(() =>
    Promise.resolve(
      backend.readFails
        ? null
        : backend.own.length > 0
          ? backend.own.map(m => m.name)
          : backend.club
    )
  ),
  copyClubCommitteeToShow: vi.fn(() => {
    backend.own = backend.club.map((name, i) => ({
      id: `s-${i}`,
      personId: null,
      name,
      sortOrder: i,
    }));
    return Promise.resolve();
  }),
  clearShowCommittee: vi.fn(() => {
    backend.own = [];
    return Promise.resolve();
  }),
  addCommitteeMember: vi.fn(),
  setCommitteeSortOrders: vi.fn(),
  removeCommitteeMember: vi.fn((_scope: unknown, id: string) => {
    backend.own = backend.own.filter(m => m.id !== id);
    return Promise.resolve();
  }),
  moveCommitteeMember: vi.fn(),
}));

vi.mock('@/lib/notifications', () => ({ notifications: { success: vi.fn(), error: vi.fn() } }));

/** The editor with the draft state Edit Show holds for it; `seen` shows the draft it reports. */
function Editor() {
  const [draft, setDraft] = useState<CommitteeDraft | null>(null);
  return (
    <>
      <ShowCommitteeEditor showId="show-1" people={[]} draft={draft} onDraftChange={setDraft} />
      <span data-testid="draft">{draft ? JSON.stringify(draft) : 'none'}</span>
    </>
  );
}

/** No committee write ran: every change here is a draft until Save Changes (MYK9-2642). */
function expectNothingWritten() {
  expect(committeeService.copyClubCommitteeToShow).not.toHaveBeenCalled();
  expect(committeeService.clearShowCommittee).not.toHaveBeenCalled();
  expect(committeeService.addCommitteeMember).not.toHaveBeenCalled();
  expect(committeeService.removeCommitteeMember).not.toHaveBeenCalled();
  expect(committeeService.setCommitteeSortOrders).not.toHaveBeenCalled();
  expect(committeeService.moveCommitteeMember).not.toHaveBeenCalled();
}

describe('ShowCommitteeEditor (MYK9-2064, MYK9-2642)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backend.club = [];
    backend.own = [];
    backend.readFails = false;
  });

  it("shows the club's committee until changed, then a draft of the show's own list", async () => {
    const user = userEvent.setup();
    backend.club = ['Pat Chair', 'Sam Typed'];
    render(<Editor />);

    expect(await screen.findByText('Pat Chair')).toBeInTheDocument();
    expect(screen.getByText(/prints the club.s committee/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Change for this show' }));

    expect(await screen.findByText(/has its own committee/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Use the club's committee" })).toBeInTheDocument();
    expect(screen.getByTestId('draft')).toHaveTextContent('"copiedFromClub":true');
    expectNothingWritten();
  });

  it("says the club's committee prints once the last own row is removed, and writes nothing", async () => {
    const user = userEvent.setup();
    backend.club = ['Pat Chair', 'Sam Typed'];
    backend.own = [{ id: 's-1', personId: null, name: 'Olive', sortOrder: 0 }];
    render(<Editor />);

    await user.click(await screen.findByRole('button', { name: 'Remove Olive' }));

    expect(await screen.findByText(/When you save, this show prints/)).toBeInTheDocument();
    expect(screen.queryByText(/has its own committee/i)).toBeNull();
    expect(screen.getByTestId('draft')).toHaveTextContent('"members":[]');
    expect(backend.own).toHaveLength(1);
    expectNothingWritten();
  });

  it('drafts "Use the club\'s committee" and can be undone', async () => {
    const user = userEvent.setup();
    backend.club = ['Pat Chair'];
    backend.own = [{ id: 's-1', personId: null, name: 'Olive', sortOrder: 0 }];
    render(<Editor />);

    await user.click(await screen.findByRole('button', { name: "Use the club's committee" }));

    expect(screen.getByTestId('draft')).toHaveTextContent('{"kind":"club"}');
    expect(
      screen.getByText(/When you save, this show prints the club.s committee/)
    ).toBeInTheDocument();
    expect(backend.own).toHaveLength(1);
    expectNothingWritten();

    await user.click(screen.getByRole('button', { name: "Keep this show's own committee" }));

    expect(screen.getByTestId('draft')).toHaveTextContent('none');
    expect(screen.getByText('Olive')).toBeInTheDocument();
  });

  it('reordering is a draft, and moving back leaves no change', async () => {
    const user = userEvent.setup();
    backend.own = [
      { id: 's-1', personId: null, name: 'Olive', sortOrder: 0 },
      { id: 's-2', personId: null, name: 'Pat', sortOrder: 1 },
    ];
    render(<Editor />);

    await user.click(await screen.findByRole('button', { name: 'Move Olive down' }));
    expect(screen.getByTestId('draft')).toHaveTextContent('"id":"s-2"');
    expectNothingWritten();

    await user.click(screen.getByRole('button', { name: 'Move Olive up' }));
    expect(screen.getByTestId('draft')).toHaveTextContent('none');
  });

  it('adds a typed name to the draft without writing it', async () => {
    const user = userEvent.setup();
    render(<Editor />);

    await user.click(await screen.findByRole('button', { name: 'Add committee member' }));
    await user.type(await screen.findByLabelText(/type their name/i), 'Kim Typed');
    await user.click(screen.getByRole('button', { name: 'Add member' }));

    expect(await screen.findByText('Kim Typed')).toBeInTheDocument();
    expect(screen.getByTestId('draft')).toHaveTextContent('"displayName":"Kim Typed"');
    expectNothingWritten();
  });

  it('refuses a name already on the list instead of failing at Save', async () => {
    const user = userEvent.setup();
    backend.own = [{ id: 's-1', personId: null, name: 'Olive', sortOrder: 0 }];
    render(<Editor />);

    await user.click(await screen.findByRole('button', { name: 'Add committee member' }));
    await user.type(await screen.findByLabelText(/type their name/i), ' olive ');
    await user.click(screen.getByRole('button', { name: 'Add member' }));

    expect(
      await screen.findByText("olive is already on this show's committee.")
    ).toBeInTheDocument();
    expect(screen.getByTestId('draft')).toHaveTextContent('none');
    expectNothingWritten();
  });

  it('says the club lists none only for a real empty list, and offers adding instead of copying', async () => {
    render(<Editor />);

    expect(await screen.findByText('The club lists no committee yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change for this show' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add committee member' })).toBeInTheDocument();
  });

  it('shows a loading state, not "none", while the read is in flight', async () => {
    render(<Editor />);

    expect(screen.queryByText('The club lists no committee yet.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change for this show' })).toBeNull();
    await screen.findByText('The club lists no committee yet.');
  });

  it('says a failed read is not "none", hides Change, and recovers on retry', async () => {
    const user = userEvent.setup();
    backend.readFails = true;
    backend.club = ['Pat Chair'];
    render(<Editor />);

    expect(await screen.findByText(/couldn.t load the club.s committee/i)).toBeInTheDocument();
    expect(screen.queryByText('The club lists no committee yet.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change for this show' })).toBeNull();

    backend.readFails = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Pat Chair')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change for this show' })).toBeInTheDocument();
  });

  it('shows why the last Save Changes did not write the committee', async () => {
    render(
      <ShowCommitteeEditor
        showId="show-1"
        people={[]}
        draft={null}
        onDraftChange={vi.fn()}
        error="We couldn't save the committee."
      />
    );
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't save the committee.");
  });
});
