/**
 * MYK9-2884/2885: the merge sheet asks the server for the preview with the pair in the order
 * chosen, takes the suggested kept record and shows blocks with their fix. Merge works only
 * while the switch is on, the preview has no block and a reason is given.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, userEvent } from '@/test/utils/testUtils';
import { mockSupabase } from '@/test/mocks/supabase';
import { MergePersonSheet, MERGE_SWITCHED_OFF } from './MergePersonSheet';

const mergeSwitch = vi.hoisted(() => ({ on: false }));
const mutate = vi.hoisted(() => vi.fn());
vi.mock('./useRunMerge', () => ({
  useMergeSwitch: () => ({ data: mergeSwitch.on }),
  useRunMerge: () => ({
    mutate,
    reset: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
  }),
}));

const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { success: toastSuccess, warning: vi.fn() } }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}));

vi.mock('@/components/common/PersonPicker', () => ({
  PersonPicker: ({ onChange }: { onChange: (id: string) => void }) => (
    <button type="button" onClick={() => onChange('other')}>
      Pick the other record
    </button>
  ),
}));

const person = (id: string, name: string) => ({
  id,
  name,
  email: `${id}@example.test`,
  has_sign_in: true,
});

function previewFor(kept: string, merged: string, blocks: unknown[] = []) {
  const names: Record<string, string> = { me: 'Kim Here', other: 'Kim There' };
  return {
    kept: person(kept, names[kept]),
    merged: person(merged, names[merged]),
    kept_sign_in_email: `${kept}@example.test`,
    other_sign_in_email: `${merged}@example.test`,
    suggested_kept_id: 'other',
    moves: [
      {
        table: 'dogs',
        column: 'owner_id',
        refers_to: 'person',
        rule: 'moves',
        rows: 3,
        collisions: 0,
      },
    ],
    roles: [],
    fills: [],
    warnings: [],
    blocks,
  };
}

beforeEach(() => {
  mergeSwitch.on = false;
  mutate.mockReset();
  toastSuccess.mockReset();
  navigate.mockReset();
  mockSupabase.rpc.mockReset();
  mockSupabase.rpc.mockImplementation(async (_name: string, args?: Record<string, unknown>) => ({
    data: previewFor(String(args?.p_kept_person_id), String(args?.p_merged_person_id)),
    error: null,
  }));
});

describe('MergePersonSheet', () => {
  it('previews the pair, then takes the suggested kept record', async () => {
    render(<MergePersonSheet open onOpenChange={vi.fn()} personId="me" />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick the other record' }));

    await waitFor(() =>
      expect(mockSupabase.rpc).toHaveBeenCalledWith('person_merge_preview', {
        p_kept_person_id: 'me',
        p_merged_person_id: 'other',
      })
    );
    // The server suggested the other record (signed in most recently), so it is asked again
    // with that record kept.
    await waitFor(() =>
      expect(mockSupabase.rpc).toHaveBeenCalledWith('person_merge_preview', {
        p_kept_person_id: 'other',
        p_merged_person_id: 'me',
      })
    );
    expect(await screen.findByText('3 dogs move to Kim There.')).toBeInTheDocument();
    expect(screen.getByText('(signed in most recently)')).toBeInTheDocument();
  });

  it('keeps Merge off while merging is switched off', async () => {
    render(<MergePersonSheet open onOpenChange={vi.fn()} personId="me" />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick the other record' }));

    expect(await screen.findByText('3 dogs move to Kim There.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge' })).toBeDisabled();
    expect(screen.getByText(MERGE_SWITCHED_OFF)).toBeInTheDocument();
    expect(screen.queryByLabelText(/why are you merging/i)).not.toBeInTheDocument();
  });

  it('merges the previewed pair once a reason is given', async () => {
    mergeSwitch.on = true;
    render(<MergePersonSheet open onOpenChange={vi.fn()} personId="me" />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick the other record' }));

    expect(await screen.findByText('3 dogs move to Kim There.')).toBeInTheDocument();
    expect(screen.queryByText(MERGE_SWITCHED_OFF)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge' })).toBeDisabled();
    expect(screen.getByText(/merge only when the person asked/i)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/why are you merging/i), '  Support ticket 12 ');
    await userEvent.click(screen.getByRole('button', { name: 'Merge' }));

    expect(mutate).toHaveBeenCalledWith(
      { keptPersonId: 'other', mergedPersonId: 'me', reason: 'Support ticket 12' },
      expect.anything()
    );
  });

  it('clears the reason when the kept record changes', async () => {
    mergeSwitch.on = true;
    render(<MergePersonSheet open onOpenChange={vi.fn()} personId="me" />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick the other record' }));
    expect(await screen.findByText('3 dogs move to Kim There.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/why are you merging/i), 'Support ticket 12');
    expect(screen.getByRole('button', { name: 'Merge' })).toBeEnabled();

    await userEvent.click(screen.getByRole('radio', { name: 'Kim Here' }));
    expect(await screen.findByText('3 dogs move to Kim Here.')).toBeInTheDocument();
    expect(screen.getByLabelText(/why are you merging/i)).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Merge' })).toBeDisabled();
  });

  it('offers Undo on the result, opening the merged record with Undo ready', async () => {
    mergeSwitch.on = true;
    mutate.mockImplementation((_input, options: { onSuccess: (r: unknown) => void }) =>
      options.onSuccess({ mergeId: 'm1', keptPersonId: 'other', emailed: 2, emailFailed: [] })
    );
    render(<MergePersonSheet open onOpenChange={vi.fn()} personId="me" />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick the other record' }));
    expect(await screen.findByText('3 dogs move to Kim There.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/why are you merging/i), 'Ticket 12');
    await userEvent.click(screen.getByRole('button', { name: 'Merge' }));

    const [message, options] = toastSuccess.mock.calls[0] as [
      string,
      { action: { label: string; onClick: () => void } },
    ];
    expect(message).toBe('Merged into Kim There. Both addresses were told.');
    expect(options.action.label).toBe('Undo merge');
    options.action.onClick();
    expect(navigate).toHaveBeenCalledWith('/people/me', { state: { undoMerge: true } });
  });

  it('shows each block with its fix and never enables Merge', async () => {
    mergeSwitch.on = true;
    mockSupabase.rpc.mockImplementation(async (_name: string, args?: Record<string, unknown>) => ({
      data: previewFor(String(args?.p_kept_person_id), String(args?.p_merged_person_id), [
        {
          code: 'show_under_way',
          message: 'This person is in a show running today or tomorrow: Fall Trial.',
          fix: 'Merge after the show is over.',
        },
      ]),
      error: null,
    }));
    render(<MergePersonSheet open onOpenChange={vi.fn()} personId="me" />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick the other record' }));

    expect(
      await screen.findByText('This person is in a show running today or tomorrow: Fall Trial.')
    ).toBeInTheDocument();
    expect(screen.getByText('Merge after the show is over.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge' })).toBeDisabled();
    expect(screen.queryByLabelText(/why are you merging/i)).not.toBeInTheDocument();
  });

  it('says when the preview cannot be read', async () => {
    mockSupabase.rpc.mockImplementation(async () => ({
      data: null,
      error: { message: 'Only a site admin can merge people.', code: '42501' },
    }));
    render(<MergePersonSheet open onOpenChange={vi.fn()} personId="me" />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick the other record' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge' })).toBeDisabled();
  });
});
