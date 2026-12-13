import { vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import type { Dog } from '@/types/dog-types';
import { BREED_NOT_SET } from '@/types/dog-types';
import { DogsGridView } from '../DogsGridView';

const dog = {
  id: 'dog-1',
  name: 'Champion Goldenworth Max',
  callName: 'Max',
  breed: 'Golden Retriever',
  sex: 'male',
  status: 'active',
  ownerId: 'owner-1',
  ownerName: 'Exhibitor Exhibitor',
  dateOfBirth: '2022-08-22',
  registrations: [
    {
      id: 'reg-1',
      organization: 'AKC',
      breed: 'Golden Retriever',
      registrationNumber: 'DN12345678',
      status: 'Active',
    },
  ],
} as unknown as Dog;

describe('DogsGridView', () => {
  // MYK9-219. The exhibitor's own name on the exhibitor's own dogs was a 14px
  // line on every card, while the dog's breed and age were nowhere.
  it('leaves the owner off the card when the roster is the viewer’s own', () => {
    render(<DogsGridView dogs={[dog]} showOwner={false} />);

    expect(screen.queryByText(/Exhibitor Exhibitor/)).not.toBeInTheDocument();
    expect(screen.getByText(/Golden Retriever/)).toBeInTheDocument();
    expect(screen.getByText(/\d+ yrs? old/)).toBeInTheDocument();
  });

  it('keeps the owner on the card everywhere else', () => {
    render(<DogsGridView dogs={[dog]} showOwner />);

    expect(screen.getByText(/Exhibitor Exhibitor/)).toBeInTheDocument();
    expect(screen.getByText(/Golden Retriever/)).toBeInTheDocument();
  });

  it('defaults to showing the owner, so an unaware caller loses nothing', () => {
    render(<DogsGridView dogs={[dog]} />);

    expect(screen.getByText(/Exhibitor Exhibitor/)).toBeInTheDocument();
  });

  it('still renders the dog’s name, badges and registration rows', () => {
    render(<DogsGridView dogs={[dog]} showOwner={false} />);

    expect(screen.getByRole('link', { name: 'Max' })).toBeInTheDocument();
    // Sex is plain text in the identity line; an active dog wears no status badge.
    expect(screen.getByText(/Male/)).toBeInTheDocument();
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
    expect(screen.getByText('AKC')).toBeInTheDocument();
    expect(screen.getByText('DN12345678')).toBeInTheDocument();
  });

  // Reconciled with OpenSpec `exhibitor-ux-remediation` 2.1/2.2: the card takes
  // breed from the shared formatter, which never substitutes `dogs.breed`.
  it('leaves the breed off, rather than the legacy breed column or a "not set" label', () => {
    const unregistered = { ...dog, breed: 'Mixed Breed', registrations: [] } as unknown as Dog;
    render(<DogsGridView dogs={[unregistered]} showOwner={false} />);

    // No breed on record is left off the card; the label and the legacy value both stay out.
    expect(screen.queryByText(new RegExp(BREED_NOT_SET))).not.toBeInTheDocument();
    expect(screen.queryByText(/Mixed Breed/)).not.toBeInTheDocument();
  });

  it('names each registry’s breed on its row when registries disagree', () => {
    const mixed = {
      ...dog,
      registrations: [
        {
          id: 'r1',
          organization: 'AKC',
          breed: 'All-American Dog',
          registrationNumber: 'PAL1',
          status: 'Active',
        },
        {
          id: 'r2',
          organization: 'UKC',
          breed: 'Mixed Breed',
          registrationNumber: 'P7',
          status: 'Active',
        },
      ],
    } as unknown as Dog;
    render(<DogsGridView dogs={[mixed]} showOwner={false} />);

    expect(screen.getByText(/Breed varies by registry/)).toBeInTheDocument();
    expect(screen.getByText('All-American Dog')).toBeInTheDocument();
    expect(screen.getByText('Mixed Breed')).toBeInTheDocument();
  });

  it('omits the age line rather than guessing when no date of birth is recorded', () => {
    const undated = { ...dog, dateOfBirth: undefined, birthDate: undefined } as unknown as Dog;
    render(<DogsGridView dogs={[undated]} showOwner={false} />);

    expect(screen.queryByText(/old$/)).not.toBeInTheDocument();
    expect(screen.getByText(/Golden Retriever/)).toBeInTheDocument();
  });

  it('badges only a status that is an exception', () => {
    const { rerender } = render(<DogsGridView dogs={[dog]} showOwner={false} />);
    expect(screen.queryByText('Active')).not.toBeInTheDocument();

    rerender(<DogsGridView dogs={[{ ...dog, status: 'retired' } as unknown as Dog]} />);
    expect(screen.getByText('Retired')).toBeInTheDocument();
  });

  it('copies a registration number and says so', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    render(<DogsGridView dogs={[dog]} showOwner={false} />);

    await user.click(screen.getByRole('button', { name: 'Copy AKC registration number' }));

    expect(writeText).toHaveBeenCalledWith('DN12345678');
    expect(await screen.findByText('AKC number copied')).toBeInTheDocument();
  });
});
