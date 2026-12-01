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
        appointedIds={new Set()}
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
        appointedIds={new Set()}
        isSaving={false}
      />
    );

    expect(await screen.findByText(/Club membership is not required/i)).toBeInTheDocument();
  });

  it('hides people who are already appointed', async () => {
    const user = userEvent.setup();
    render(
      <AppointSecretaryDialog
        open
        onClose={() => {}}
        onAppoint={() => {}}
        people={people}
        appointedIds={new Set(['p-member'])}
        isSaving={false}
      />
    );

    // Both fixtures' emails match, so only the appointed filter can hide Ada.
    await user.type(screen.getByLabelText('Person'), 'example.com');
    expect(await screen.findByText('Johnson, Katherine')).toBeInTheDocument();
    expect(screen.queryByText('Lovelace, Ada')).toBeNull();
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
        appointedIds={new Set()}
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
        appointedIds={new Set()}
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
        appointedIds={new Set()}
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
        appointedIds={new Set()}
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
