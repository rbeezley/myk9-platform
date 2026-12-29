/**
 * MYK9-3740: the refund policy and venue forms save with their own buttons. Their typing must
 * survive a tab change, and nothing may close the panel over it without asking.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ClubEditPanel } from '../ClubEditPanel';
import { loadPolicy } from '@/components/shows/withdrawalPolicyCardData';

vi.mock('@/components/shows/withdrawalPolicyCardData', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/components/shows/withdrawalPolicyCardData')>();
  return {
    ...actual,
    loadPolicy: vi.fn(async () => ({ form: actual.EMPTY_FORM, inheritance: null })),
  };
});

vi.mock('@/hooks/queries/useClubVenueProfiles', () => {
  const idle = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false });
  return {
    useClubVenueProfiles: () => ({ data: [], isLoading: false, isError: false }),
    useCreateVenueProfile: idle,
    useUpdateVenueProfile: idle,
    useDeleteVenueProfile: idle,
  };
});

const createTemplate = vi.hoisted(() => vi.fn(async (): Promise<void> => undefined));

vi.mock('@/hooks/queries/usePremiumTemplates', async () => {
  // Real mutations, so a save that has not answered reads as pending.
  const { useMutation } = await import('@tanstack/react-query');
  const useSave = () => useMutation({ mutationFn: createTemplate, networkMode: 'always' });
  return {
    useClubPremiumTemplates: () => ({ data: [], isLoading: false }),
    useCreatePremiumTemplate: useSave,
    useUpdatePremiumTemplate: useSave,
    useDeletePremiumTemplate: useSave,
  };
});

const club = { id: 'club-1', name: 'Heartland Scent Work Club' };
const goTo = (tab: RegExp) => fireEvent.click(screen.getByRole('tab', { name: tab }));
const saveButton = () => screen.getByRole('button', { name: 'Save Changes' });

function renderPanel() {
  const onClose = vi.fn();
  render(
    <ClubEditPanel
      open
      onClose={onClose}
      clubId={club.id}
      clubName={club.name}
      initialClubData={club}
    />
  );
  return onClose;
}

async function typePolicyNotes(value: string) {
  const notes = await screen.findByLabelText('Policy notes (optional)');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save policy' })).toBeEnabled());
  fireEvent.change(notes, { target: { value } });
}

async function typeVenueName(value: string) {
  goTo(/Premium/);
  fireEvent.click(await screen.findByRole('button', { name: /New Venue/ }));
  fireEvent.change(screen.getByLabelText('Venue name'), { target: { value } });
}

describe('ClubEditPanel section drafts', () => {
  it('keeps refund policy notes across a tab change', async () => {
    renderPanel();
    await typePolicyNotes('TEST');

    goTo(/Contact/);
    goTo(/Basic/);

    expect(screen.getByLabelText('Policy notes (optional)')).toHaveValue('TEST');
  });

  it('keeps a new venue form across a tab change', async () => {
    renderPanel();
    await typeVenueName('Heartland Park');

    goTo(/Contact/);
    goTo(/Premium/);

    expect(screen.getByLabelText('Venue name')).toHaveValue('Heartland Park');
  });

  it('holds Save Changes, naming the button to use, while a venue is unsaved', async () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText(/Club Name/), { target: { value: 'New name' } });
    expect(saveButton()).toBeEnabled();

    await typeVenueName('Heartland Park');
    expect(saveButton()).toBeDisabled();
    expect(screen.getByTestId('edit-panel-save-blocked')).toHaveTextContent('Save venue');
  });

  it('asks before Cancel drops unsaved policy notes', async () => {
    const onClose = renderPanel();
    await typePolicyNotes('TEST');
    expect(screen.getByTestId('edit-panel-save-blocked')).toHaveTextContent('Save policy');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText(/discard/i, { selector: 'h2' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('releases Save Changes once the typing is taken back', async () => {
    renderPanel();
    await typePolicyNotes('TEST');
    await typePolicyNotes('');

    expect(screen.queryByTestId('edit-panel-save-blocked')).not.toBeInTheDocument();
  });

  it('starts clean when reopened for another club', async () => {
    const props = { onClose: () => {}, clubName: club.name, initialClubData: club };
    const { rerender } = render(<ClubEditPanel open clubId="club-1" {...props} />);
    await typePolicyNotes('TEST');

    rerender(<ClubEditPanel open={false} clubId="club-1" {...props} />);
    rerender(<ClubEditPanel open clubId="club-2" {...props} />);

    expect(await screen.findByLabelText('Policy notes (optional)')).toHaveValue('');
    expect(screen.queryByTestId('edit-panel-save-blocked')).not.toBeInTheDocument();
  });

  it('keeps edits made while a new template is still saving', async () => {
    let answer = () => {};
    createTemplate.mockReturnValueOnce(new Promise<void>(resolve => (answer = resolve)));
    const onClose = renderPanel();
    goTo(/Premium/);
    fireEvent.click(await screen.findByRole('button', { name: /New Template/ }));
    fireEvent.change(screen.getAllByPlaceholderText('Scent Work')[0]!, {
      target: { value: 'Mine' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // The template form and its buttons hold still until the save answers.
    await waitFor(() => expect(screen.getAllByPlaceholderText('Scent Work')[0]!).toBeDisabled());
    expect(screen.getByRole('button', { name: /New Template/ })).toBeDisabled();
    goTo(/Basic/);
    fireEvent.change(screen.getByLabelText(/Club Name/), { target: { value: 'New name' } });
    await act(async () => answer());

    goTo(/Premium/);
    await waitFor(() => expect(screen.queryByText('New Template', { selector: 'h4' })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    goTo(/Basic/);
    expect(screen.getByLabelText(/Club Name/)).toHaveValue('New name');
  });

  it('does not take typing into a refund policy that has not loaded', async () => {
    vi.mocked(loadPolicy).mockRejectedValueOnce(new Error('offline'));
    renderPanel();
    await screen.findByText(/could not load the current policy/i);

    expect(screen.getByLabelText('Policy notes (optional)')).toBeDisabled();
  });

  it('will not replace an unsaved venue with a new one', async () => {
    renderPanel();
    await typeVenueName('Heartland Park');

    expect(screen.getByRole('button', { name: /New Venue/ })).toBeDisabled();
  });

  it('will not replace an unsaved template with a new one', async () => {
    renderPanel();
    goTo(/Premium/);
    const add = await screen.findByRole('button', { name: /New Template/ });
    fireEvent.click(add);
    fireEvent.change(screen.getAllByPlaceholderText('Scent Work')[0]!, {
      target: { value: 'Mine' },
    });

    expect(add).toBeDisabled();
  });
});
