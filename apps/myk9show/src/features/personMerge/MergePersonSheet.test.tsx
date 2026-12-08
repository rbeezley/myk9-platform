/**
 * MYK9-2884: the merge sheet previews a pair and never merges. It asks the server for the
 * preview with the pair in the order chosen, takes the suggested kept record, shows blocks
 * with their fix, and keeps the Merge button disabled in this phase.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, userEvent } from '@/test/utils/testUtils';
import { mockSupabase } from '@/test/mocks/supabase';
import { MergePersonSheet, MERGE_SWITCHED_OFF } from './MergePersonSheet';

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

  it('shows each block with its fix and never enables Merge', async () => {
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
    expect(screen.getByText(MERGE_SWITCHED_OFF)).toBeInTheDocument();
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
