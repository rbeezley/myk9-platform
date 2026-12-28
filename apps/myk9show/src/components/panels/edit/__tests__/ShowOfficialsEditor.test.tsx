/**
 * MYK9-2642: the Personnel tab's controls hold a draft until Save Changes. Nothing here calls the
 * server except creating a person ("Add new"), which is not an assignment. The writes themselves
 * are covered in savePersonnel.test.ts; the Save and Cancel path of the whole panel in
 * ShowEditPanel.personnel.test.tsx.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/utils/testUtils';
import type { OfficialPickerProps } from '@/components/shows/wizard/steps/OfficialPicker';

const harness = vi.hoisted(() => ({
  rpc: vi.fn(),
  createUser: vi.fn(async () => ({ data: { id: 'created-1' }, error: null })),
  updateUser: vi.fn(async () => ({ data: null, error: null })),
  people: [] as Array<Record<string, string>>,
  officials: {
    secretaries: [] as unknown[],
    chairmen: [] as unknown[],
    stewards: [] as unknown[],
  },
  createError: undefined as unknown,
}));

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc: harness.rpc } }));
vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({ data: harness.officials, isLoading: false }),
  fetchShowOfficials: async () => harness.officials,
}));
vi.mock('@/store/userStore', () => ({
  useUserStore: () => ({
    people: harness.people,
    loadPeople: vi.fn(),
    loadUsers: vi.fn(),
  }),
}));
vi.mock('@/components/committee/ShowCommitteeEditor', () => ({ ShowCommitteeEditor: () => null }));
vi.mock('@/services/database/users', () => ({
  createUser: harness.createUser,
  updateUser: harness.updateUser,
}));
vi.mock('@/components/shows/wizard/steps/OfficialPicker', () => ({
  OfficialPicker: ({
    label,
    selectedPersonId,
    excludePersonIds,
    onSelect,
    onCreatePerson,
  }: Pick<
    OfficialPickerProps,
    'label' | 'selectedPersonId' | 'excludePersonIds' | 'onSelect' | 'onCreatePerson'
  >) => (
    <>
      <span data-testid={`excluded ${label}`}>{(excludePersonIds ?? []).join(',')}</span>
      <span data-testid={`selected ${label}`}>{selectedPersonId ?? ''}</span>
      <button onClick={() => void onSelect('new-person')}>{`pick ${label}`}</button>
      <button onClick={() => void onSelect('c1')}>{`pick current ${label}`}</button>
      {/* The real picker's "Add new": create the person, then select the id it returns. */}
      <button
        onClick={() =>
          void onCreatePerson(
            {
              firstName: 'Priya',
              lastName: 'Raman',
              email: 'p@example.com',
              phone: '(555) 010-2020',
            },
            { excludePersonIds }
          )
            .then(onSelect)
            .catch((err: unknown) => {
              harness.createError = err;
            })
        }
      >{`add new ${label}`}</button>
    </>
  ),
}));

import { ShowOfficialsEditor } from '../ShowOfficialsEditor';
import { PersonnelDraftProvider, usePersonnelDraftState } from '../usePersonnelDraft';
import { OfficialAlreadyHoldsRoleError } from '@/components/shows/wizard/steps/useCreateOfficialPerson';

const SHOW = 'show-1';

function Host({ children }: { children: ReactNode }) {
  const api = usePersonnelDraftState(SHOW);
  return (
    <PersonnelDraftProvider value={api}>
      {children}
      <span data-testid="draft">{JSON.stringify(api.draft)}</span>
      <span data-testid="dirty">{String(api.dirty)}</span>
    </PersonnelDraftProvider>
  );
}

const renderEditor = () =>
  renderWithProviders(
    <Host>
      <ShowOfficialsEditor showId={SHOW} />
    </Host>
  );

const holder = (personId: string, firstName: string, lastName: string) => ({
  personId,
  firstName,
  lastName,
  email: null,
  mailingAddress: null as string | null,
});

describe('ShowOfficialsEditor draft (MYK9-2642)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    harness.rpc.mockResolvedValue({ error: null });
    harness.officials = { secretaries: [], chairmen: [], stewards: [] };
    harness.createError = undefined;
    harness.people = [{ id: 'new-person', firstName: 'Alex', lastName: 'Whitfield' }];
  });

  it('keeps every holder of the other role out of each picker, not only the first', () => {
    harness.officials.secretaries = [holder('s1', 'A', 'One'), holder('s2', 'B', 'Two')];
    harness.officials.chairmen = [holder('c1', 'C', 'Three'), holder('c2', 'D', 'Four')];
    renderEditor();

    expect(screen.getByTestId('excluded Trial Chair')).toHaveTextContent('s1,s2');
    expect(screen.getByTestId('excluded Trial Secretary')).toHaveTextContent('c1,c2');
  });

  it('picking a Chair is a draft: it marks the panel dirty and calls nothing', async () => {
    harness.officials.chairmen = [holder('old-1', 'Caleb', 'Morgan')];
    renderEditor();
    await userEvent.click(screen.getByText('pick Trial Chair'));

    expect(screen.getByTestId('dirty')).toHaveTextContent('true');
    expect(screen.getByTestId('selected Trial Chair')).toHaveTextContent('new-person');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Alex Whitfield will be Trial Chair when you save.'
    );
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it('keeps the pending Chair out of the Secretary picker', async () => {
    harness.officials.chairmen = [holder('old-1', 'Caleb', 'Morgan')];
    renderEditor();
    await userEvent.click(screen.getByText('pick Trial Chair'));

    expect(screen.getByTestId('excluded Trial Secretary')).toHaveTextContent('new-person');
  });

  it('picking the current holder again puts the role back to unchanged', async () => {
    harness.officials.chairmen = [holder('c1', 'Caleb', 'Morgan')];
    renderEditor();
    await userEvent.click(screen.getByText('pick Trial Chair'));
    expect(screen.getByTestId('dirty')).toHaveTextContent('true');

    await userEvent.click(screen.getByText('pick current Trial Chair'));

    expect(screen.getByTestId('dirty')).toHaveTextContent('false');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('drafts a Steward the same way', async () => {
    renderEditor();
    await userEvent.click(screen.getByText('pick Steward'));
    expect(screen.getByRole('status')).toHaveTextContent('Alex Whitfield will be Steward');
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it('names a person added with "Add new", not "The new person"', async () => {
    renderEditor();
    await userEvent.click(screen.getByText('add new Trial Chair'));

    expect(
      await screen.findByText('Priya Raman will be Trial Chair when you save.')
    ).toBeInTheDocument();
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  // MYK9-2493: the form requires a phone; Edit Show dropped it on the way to the database.
  it('saves the phone typed in "Add new" on the created person', async () => {
    renderEditor();
    await userEvent.click(screen.getByText('add new Trial Chair'));

    await waitFor(() =>
      expect(harness.createUser).toHaveBeenCalledWith({
        first_name: 'Priya',
        last_name: 'Raman',
        email: 'p@example.com',
        phone: '(555) 010-2020',
      })
    );
  });

  it('reuses the person already on file with that email and keeps her phone current', async () => {
    harness.people = [
      {
        id: 'on-file',
        firstName: 'Priya',
        lastName: 'Raman-Holt',
        email: 'P@example.com',
        phone: '(555) 000-0000',
      },
    ];
    renderEditor();
    await userEvent.click(screen.getByText('add new Trial Chair'));

    expect(
      await screen.findByText('Priya Raman-Holt will be Trial Chair when you save.')
    ).toBeInTheDocument();
    expect(harness.updateUser).toHaveBeenCalledWith('on-file', { phone: '(555) 010-2020' });
    expect(harness.createUser).not.toHaveBeenCalled();
  });

  it('refuses "Add new" for an email whose person the server has in the other role', async () => {
    harness.people = [
      { id: 'sec-1', firstName: 'Priya', lastName: 'Raman', email: 'p@example.com', phone: '' },
    ];
    harness.officials.secretaries = [holder('sec-1', 'Priya', 'Raman')];
    renderEditor();

    await userEvent.click(screen.getByText('add new Trial Chair'));

    await waitFor(() => expect(harness.createError).toBeInstanceOf(OfficialAlreadyHoldsRoleError));
    expect(harness.updateUser).not.toHaveBeenCalled();
    expect(harness.createUser).not.toHaveBeenCalled();
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');
  });
});

describe('ShowOfficialsEditor mailing address for the premium (MYK9-2065, MYK9-2642)', () => {
  const label = 'Trial Chair: Mailing address for the premium';

  beforeEach(() => {
    vi.clearAllMocks();
    harness.rpc.mockResolvedValue({ error: null });
    harness.officials = { secretaries: [], chairmen: [], stewards: [] };
    harness.people = [{ id: 'new-person', firstName: 'Alex', lastName: 'Whitfield' }];
  });

  it('offers no field until a Chair or Secretary is named', () => {
    renderEditor();
    expect(screen.queryByLabelText(/Mailing address for the premium/)).toBeNull();
  });

  it('holds what is typed as a draft, even after the field loses focus', async () => {
    harness.officials.chairmen = [holder('c1', 'Caleb', 'Morgan')];
    renderEditor();

    await userEvent.type(screen.getByLabelText(label), 'PO Box 77');
    await userEvent.tab();

    expect(screen.getByLabelText(label)).toHaveValue('PO Box 77');
    expect(screen.getByTestId('dirty')).toHaveTextContent('true');
    expect(screen.getByTestId('draft')).toHaveTextContent('"addresses":{"chairman":"PO Box 77"}');
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it('starts from the saved address, and typing it back leaves nothing to save', async () => {
    harness.officials.secretaries = [{ ...holder('s1', 'Sam', 'Sec'), mailingAddress: 'PO Box 9' }];
    renderEditor();
    const field = screen.getByLabelText('Trial Secretary: Mailing address for the premium');
    expect(field).toHaveValue('PO Box 9');

    await userEvent.clear(field);
    expect(screen.getByTestId('dirty')).toHaveTextContent('true');
    await userEvent.type(field, 'PO Box 9');

    expect(screen.getByTestId('dirty')).toHaveTextContent('false');
  });

  it("starts a replaced Chair with an empty field, not the old official's address", async () => {
    harness.officials.chairmen = [
      { ...holder('c1', 'Caleb', 'Morgan'), mailingAddress: 'PO Box 1' },
    ];
    renderEditor();
    expect(screen.getByLabelText(label)).toHaveValue('PO Box 1');

    await userEvent.click(screen.getByText('pick Trial Chair'));

    expect(screen.getByLabelText(label)).toHaveValue('');
  });
});
