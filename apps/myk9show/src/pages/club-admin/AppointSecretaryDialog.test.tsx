/**
 * The Appoint show secretary dialog (header Add menu, MYK9-2364). The list-side assertions the old
 * Show secretaries tab carried now live in ClubMembersManager.showAccess.test.tsx (rows, revoke)
 * and ClubMembersManager.cards.test.tsx (warnings, requests).
 */
import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { AppointSecretaryDialog } from './AppointSecretaryDialog';
import type { User } from '@/types/user-types';

const people: User[] = [
  { id: 'p-member', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' },
  { id: 'p-outsider', firstName: 'Katherine', lastName: 'Johnson', email: 'kj@example.com' },
] as unknown as User[];

const secretary = (personId: string, personName: string, personEmail: string) => ({
  personId,
  personName,
  personEmail,
  isClubMember: false,
  membershipStatus: null,
});

describe('AppointSecretaryDialog', () => {
  it('offers people who are not club members', async () => {
    // The picker must NOT be filtered to the roster. Filtering it to members is the
    // exact bug this work removes from the database, reintroduced in the client.
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={() => {}}
        people={people}
        appointed={[]}
        isSaving={false}
      />
    );

    await user.type(screen.getByLabelText('Person'), 'Kath');
    expect(await screen.findByText('Johnson, Katherine')).toBeInTheDocument();
  });

  it('says membership is not required', async () => {
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={() => {}}
        people={people}
        appointed={[]}
        isSaving={false}
      />
    );

    expect(await screen.findByText(/Club membership is not required/i)).toBeInTheDocument();
  });

  it('shows a current secretary as already appointed, without letting them be picked', async () => {
    const appointed: string[] = [];
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={personId => appointed.push(personId)}
        people={people}
        appointed={[secretary('p-member', 'Ada Lovelace', 'ada@example.com')]}
        isSaving={false}
      />
    );

    // Mixed result: one current secretary, one eligible person.
    await user.type(screen.getByLabelText('Person'), 'example.com');
    const row = screen.getByRole('button', { name: /Lovelace, Ada/ });
    expect(row).toHaveTextContent('Already a show secretary');
    expect(row).toBeDisabled();
    expect(screen.getByRole('button', { name: /Johnson, Katherine/ })).toBeEnabled();

    await user.click(row);
    expect(screen.getByRole('button', { name: /^appoint$/i })).toBeDisabled();
    expect(appointed).toEqual([]);
  });

  it('finds a current secretary the people directory does not hold', async () => {
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={() => {}}
        people={[]}
        appointed={[secretary('p-pro', 'Grace Hopper', 'grace@example.com')]}
        isSaving={false}
      />
    );

    await user.type(screen.getByLabelText('Person'), 'Grace Hopper');
    expect(screen.getByRole('button', { name: /Hopper, Grace/ })).toHaveTextContent(
      'Already a show secretary'
    );

    await user.clear(screen.getByLabelText('Person'));
    await user.type(screen.getByLabelText('Person'), 'Hopper, Grace');
    expect(screen.getByRole('button', { name: /Hopper, Grace/ })).toBeDisabled();
  });

  it('finds a current secretary by the email on their appointment', async () => {
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={() => {}}
        people={people}
        appointed={[secretary('p-member', 'Ada Lovelace', 'ada@newmail.com')]}
        isSaving={false}
      />
    );

    await user.type(screen.getByLabelText('Person'), 'ada@newmail.com');
    expect(screen.getByRole('button', { name: /Lovelace, Ada/ })).toBeDisabled();
  });

  it('suggests what to do when nobody matches', async () => {
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={() => {}}
        people={people}
        appointed={[]}
        isSaving={false}
      />
    );

    await user.type(screen.getByLabelText('Person'), 'zzzz');
    expect(
      screen.getByText(
        'No people found. Check the email on their myK9Show account, or ask them to sign up first.'
      )
    ).toBeInTheDocument();
  });

  it('appoints the selected person', async () => {
    const appointed: string[] = [];
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={personId => appointed.push(personId)}
        people={people}
        appointed={[]}
        isSaving={false}
      />
    );

    await user.type(screen.getByLabelText('Person'), 'Kath');
    await user.click(await screen.findByText('Johnson, Katherine'));
    await user.click(screen.getByRole('button', { name: /^appoint$/i }));

    expect(appointed).toEqual(['p-outsider']);
  });
});

describe('AppointSecretaryDialog before a search (MYK9-1983)', () => {
  it('lists no names or emails until two characters are typed', async () => {
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={() => {}}
        people={people}
        appointed={[]}
        isSaving={false}
      />
    );

    expect(screen.getByText('Type a name, email or phone to find someone.')).toBeInTheDocument();
    expect(screen.queryByText('Johnson, Katherine')).toBeNull();
    expect(screen.queryByText('kj@example.com')).toBeNull();

    await user.type(screen.getByLabelText('Person'), 'K');
    expect(screen.queryByText('Johnson, Katherine')).toBeNull();

    await user.type(screen.getByLabelText('Person'), 'a');
    expect(screen.getByText('Johnson, Katherine')).toBeInTheDocument();
    expect(screen.queryByText('Type a name, email or phone to find someone.')).toBeNull();
  });
});

describe('AppointSecretaryDialog title', () => {
  it('is titled "Appoint show secretary"', () => {
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={() => {}}
        people={people}
        appointed={[]}
        isSaving={false}
      />
    );

    expect(screen.getByRole('heading', { name: 'Appoint show secretary' })).toBeInTheDocument();
  });
});

describe('AppointSecretaryDialog selection', () => {
  it('drops the selection when a new search hides the chosen person', async () => {
    const appointed: string[] = [];
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={personId => appointed.push(personId)}
        people={people}
        appointed={[]}
        isSaving={false}
      />
    );

    await user.type(screen.getByLabelText('Person'), 'Kath');
    await user.click(await screen.findByText('Johnson, Katherine'));
    expect(screen.getByRole('button', { name: /^appoint$/i })).toBeEnabled();

    await user.clear(screen.getByLabelText('Person'));
    await user.type(screen.getByLabelText('Person'), 'Ada');

    expect(screen.queryByText('Johnson, Katherine')).toBeNull();
    expect(screen.getByRole('button', { name: /^appoint$/i })).toBeDisabled();
    expect(appointed).toEqual([]);
  });
});
