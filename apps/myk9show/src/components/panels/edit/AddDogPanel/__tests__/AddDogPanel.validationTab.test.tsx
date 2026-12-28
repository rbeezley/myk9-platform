import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';
import { AddDogPanel } from '../index';

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({
    addDog: vi.fn(),
    addDogOfflineFirst: vi.fn(),
    dogs: [],
    isLoading: false,
    error: null,
  }),
}));

// MYK9-885: Save from the Registration tab listed call name / sex / date of
// birth, which live on the Essential tab. Save must now take the user there.
describe('AddDogPanel validation failure (MYK9-885)', () => {
  it('a jump to the last tab over an unfinished Essential tab lands on Essential and focuses call name', async () => {
    // A secretary may leave Registration empty, so Essential is the first unfinished tab.
    render(
      <AddDogPanel open onClose={vi.fn()} onDogCreated={vi.fn()} userRole={UserRole.SECRETARY} />
    );

    // Add Dog only exists on the last tab, and the tab bar cannot skip ahead of
    // an unfinished tab (MYK9-931, decision 13): the click holds the user on the
    // tab with the missing field instead of reaching a Save that would fail.
    fireEvent.click(screen.getByRole('tab', { name: /optional details/i }));

    expect(screen.getByRole('tab', { name: /essential/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('callName')));
    expect(await screen.findByTestId('edit-panel-step-blocked')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^add dog$/i })).not.toBeInTheDocument();
  });

  // MYK9-1162: an exhibitor cannot move past Registration with none, and the gate says why.
  it('holds an exhibitor on Registration with the reason, and focuses the step heading', async () => {
    render(<AddDogPanel open onClose={vi.fn()} onDogCreated={vi.fn()} />);

    fireEvent.click(screen.getByRole('tab', { name: /essential/i }));

    expect(screen.getByRole('tab', { name: /registration/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(await screen.findByTestId('edit-panel-step-blocked')).toHaveTextContent(
      "Enter your dog's registration number to continue"
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(document.getElementById('registration-tab-heading'))
    );
  });
  // MYK9-1963: the rule stays, the dead end goes. From the wizard the secretary is one tap away.
  it('gives an exhibitor one tap to the show secretary from Add Dog, in a new tab so the form survives', () => {
    render(
      <AddDogPanel open onClose={vi.fn()} onDogCreated={vi.fn()} createdFromShowId="show-7" />
    );

    const link = screen.getByRole('link', { name: 'Message the show secretary' });
    expect(link).toHaveAttribute('href', '/messages/show-7');
    expect(link).toHaveAttribute('target', '_blank');
    expect(
      screen.getByText(/who can enter your dog and hold its place until the number arrives/)
    ).toBeInTheDocument();
  });

  it('from My Dogs, where no show is known, says whom to ask instead of linking a thread', () => {
    render(<AddDogPanel open onClose={vi.fn()} onDogCreated={vi.fn()} />);

    expect(screen.getByText(/Ask the secretary of the show you want to enter/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Message the show secretary' })).toBeNull();
  });

  // MYK9-3696: an ASCA dog competes without a number, so nothing is "held" for one.
  it('on an ASCA show, says the secretary can enter the dog without a number', () => {
    render(
      <AddDogPanel
        open
        onClose={vi.fn()}
        onDogCreated={vi.fn()}
        createdFromShowId="show-7"
        defaultRegistryId="ASCA"
      />
    );

    expect(
      screen.getByText(/who can enter your dog without one\. ASCA only needs a number/)
    ).toBeInTheDocument();
    expect(screen.getByText(/No ASCA number\?/)).toBeInTheDocument();
    expect(screen.queryByText(/hold its place/)).toBeNull();
  });

  it('from My Dogs, follows the organization picked in the form', async () => {
    const user = userEvent.setup();
    render(<AddDogPanel open onClose={vi.fn()} onDogCreated={vi.fn()} />);
    expect(screen.getByText(/hold its place until the number arrives/)).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: /organization/i }));
    await user.click(await screen.findByRole('option', { name: /^ASCA/ }));

    expect(await screen.findByText(/No ASCA number\?/)).toBeInTheDocument();
    expect(screen.queryByText(/hold its place/)).toBeNull();
  });

  it('does not offer a secretary to staff, who may add a dog with no number', () => {
    render(
      <AddDogPanel
        open
        onClose={vi.fn()}
        onDogCreated={vi.fn()}
        userRole={UserRole.SECRETARY}
        createdFromShowId="show-7"
      />
    );

    expect(screen.queryByText(/Number not issued yet/)).toBeNull();
  });
});
