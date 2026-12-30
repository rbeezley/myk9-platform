/**
 * MYK9-1983: the Add Member and Assign Officer pickers list nobody until a search of two or
 * more characters is typed. Rendered output, so a picker that bypasses the shared helper
 * fails here, not just in the helper's unit test.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { AddMemberDialog, AssignOfficerDialog } from './ClubMemberDialogs';
import type { User } from '@/types/user-types';
import type { ClubMember } from '@/types/club-membership-types';

const PROMPT = 'Type a name, email or phone to find someone.';

const people = [
  { id: 'p-ada', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' },
  { id: 'p-kj', firstName: 'Katherine', lastName: 'Johnson', email: 'kj@example.com' },
] as unknown as User[];

const adaMember: ClubMember = {
  id: 'm-ada',
  clubId: 'club-1',
  personId: 'p-ada',
  membershipType: 'full',
  membershipStatus: 'active',
  joinedDate: null,
  duesPaidThrough: null,
  votingEligible: true,
  notes: null,
};

const pickers = [
  {
    name: 'Add Member',
    renderPicker: () =>
      render(
        <AddMemberDialog
          open
          onClose={() => {}}
          onSave={() => {}}
          people={people}
          members={[]}
          directoryReady
          isSaving={false}
        />
      ),
  },
  {
    name: 'Assign Officer',
    renderPicker: () =>
      render(
        <AssignOfficerDialog
          open
          onClose={() => {}}
          onSave={() => {}}
          members={[adaMember]}
          people={people}
          isSaving={false}
        />
      ),
  },
];

describe.each(pickers)('$name picker', ({ renderPicker }) => {
  it('opens with no names or emails, only the prompt', () => {
    renderPicker();

    expect(screen.getByText(PROMPT)).toBeInTheDocument();
    for (const text of [
      'Lovelace, Ada',
      'ada@example.com',
      'Johnson, Katherine',
      'kj@example.com',
    ]) {
      expect(screen.queryByText(text)).toBeNull();
    }
    expect(screen.queryByText(/Showing the first/)).toBeNull();
  });

  it('still lists nobody after one character', async () => {
    const user = userEvent.setup();
    renderPicker();

    await user.type(screen.getByLabelText('Person'), 'K');

    expect(screen.getByText(PROMPT)).toBeInTheDocument();
    expect(screen.queryByText('Johnson, Katherine')).toBeNull();
  });

  it('shows matches from two characters', async () => {
    const user = userEvent.setup();
    renderPicker();

    await user.type(screen.getByLabelText('Person'), 'Ka');

    expect(screen.getByText('Johnson, Katherine')).toBeInTheDocument();
    expect(screen.queryByText('Lovelace, Ada')).toBeNull();
    expect(screen.queryByText(PROMPT)).toBeNull();
  });
});

describe('Assign Officer picker', () => {
  it('still marks club members once a search matches them', async () => {
    const user = userEvent.setup();
    pickers[1]!.renderPicker();

    await user.type(screen.getByLabelText('Person'), 'example');

    expect(screen.getByText('Lovelace, Ada')).toBeInTheDocument();
    expect(screen.getByText('Member')).toBeInTheDocument();
  });
});

describe('Assign Officer typed name (MYK9-2045)', () => {
  it('lists the Secretary position as Club secretary, keeping the stored value', () => {
    pickers[1]!.renderPicker();

    const option = screen.getByRole('option', { name: 'Club secretary' }) as HTMLOptionElement;
    expect(option.value).toBe('secretary');
  });

  it('cannot save until a person is picked or a name is typed', async () => {
    const user = userEvent.setup();
    pickers[1]!.renderPicker();

    const save = screen.getByRole('button', { name: 'Assign Officer' });
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('Not on myK9Show? Type their name'), '   ');
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('Not on myK9Show? Type their name'), 'Pat Typed');
    expect(save).toBeEnabled();
  });

  it('hands a typed name over as displayName, trimmed, with no personId', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <AssignOfficerDialog
        open
        onClose={() => {}}
        onSave={onSave}
        members={[adaMember]}
        people={people}
        isSaving={false}
      />
    );

    await user.type(screen.getByLabelText('Not on myK9Show? Type their name'), '  Pat Typed ');
    await user.click(screen.getByRole('button', { name: 'Assign Officer' }));

    expect(onSave).toHaveBeenCalledWith({ displayName: 'Pat Typed' }, 'president');
  });

  it('hands a picked person over as personId', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <AssignOfficerDialog
        open
        onClose={() => {}}
        onSave={onSave}
        members={[adaMember]}
        people={people}
        isSaving={false}
      />
    );

    await user.type(screen.getByLabelText('Person'), 'Ka');
    await user.click(screen.getByText('Johnson, Katherine'));
    await user.click(screen.getByRole('button', { name: 'Assign Officer' }));

    expect(onSave).toHaveBeenCalledWith({ personId: 'p-kj' }, 'president');
  });
});

describe('Add Member with someone already a member (MYK9-3777)', () => {
  const renderWith = (member: Partial<ClubMember>, directoryReady = true) => {
    const onSave = vi.fn();
    render(
      <AddMemberDialog
        open
        onClose={() => {}}
        onSave={onSave}
        people={people}
        directoryReady={directoryReady}
        members={[
          {
            ...adaMember,
            personName: 'Ada Lovelace',
            personEmail: 'ada@example.com',
            ...member,
          },
        ]}
        isSaving={false}
      />
    );
    return onSave;
  };

  it.each(['Love', 'Lovelace, Ada', 'ada@example.com'])(
    'lists them as already a member for "%s", not selectable',
    async search => {
      const user = userEvent.setup();
      renderWith({});

      await user.type(screen.getByLabelText('Person'), search);

      const row = screen.getByRole('button', { name: /Ada Lovelace/ });
      expect(row).toHaveTextContent('Already a member');
      expect(row).toBeDisabled();
      expect(screen.queryByText(/No people found/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Add Member' })).toBeDisabled();
    }
  );

  it('names the status of a membership that is not active', async () => {
    const user = userEvent.setup();
    renderWith({ membershipStatus: 'resigned' });

    await user.type(screen.getByLabelText('Person'), 'Ada');

    expect(screen.getByRole('button', { name: /Ada Lovelace/ })).toHaveTextContent(
      'Already a member (Resigned)'
    );
  });

  it('finds a member the directory does not list', async () => {
    const user = userEvent.setup();
    renderWith({ personId: 'p-gone', personName: 'Grace Hopper', personEmail: 'gh@example.com' });

    await user.type(screen.getByLabelText('Person'), 'Hopper, Grace');

    expect(screen.getByRole('button', { name: /Grace Hopper/ })).toBeDisabled();
  });

  it('says what to do when nobody matches', async () => {
    const user = userEvent.setup();
    renderWith({});

    await user.type(screen.getByLabelText('Person'), 'zzz');

    expect(
      screen.getByText(
        'No people found. Check the email on their myK9Show account and refresh the page. If they are still missing, ask them to sign up.'
      )
    ).toBeInTheDocument();
  });

  it('drops a pick that a new search hides', async () => {
    const user = userEvent.setup();
    const onSave = renderWith({});

    await user.type(screen.getByLabelText('Person'), 'Ka');
    await user.click(screen.getByText('Johnson, Katherine'));
    expect(screen.getByRole('button', { name: 'Add Member' })).toBeEnabled();
    await user.clear(screen.getByLabelText('Person'));
    await user.type(screen.getByLabelText('Person'), 'Ada');

    expect(screen.getByRole('button', { name: 'Add Member' })).toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does not tell the admin to have them sign up while the directory is short', async () => {
    const user = userEvent.setup();
    renderWith({}, false);

    await user.type(screen.getByLabelText('Person'), 'zzz');

    expect(screen.getByText(/not fully loaded/)).toBeInTheDocument();
    expect(screen.getByText(/refresh the page/)).toBeInTheDocument();
    expect(screen.queryByText(/sign up/)).toBeNull();
  });
});
