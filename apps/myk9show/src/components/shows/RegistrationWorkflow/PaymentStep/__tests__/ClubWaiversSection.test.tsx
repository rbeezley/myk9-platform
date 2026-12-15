import { describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { ClubWaiversSection } from '../ClubWaiversSection';
import type { WizardClubWaivers } from '@/features/waivers/useWizardClubWaivers';

function waivers(overrides: Partial<WizardClubWaivers> = {}): WizardClubWaivers {
  return {
    status: 'ready',
    waivers: [
      {
        waiverId: 'w-1',
        versionId: 'v-3',
        version: 3,
        title: 'Facility and grounds rules',
        body: 'Keep dogs leashed.',
      },
    ],
    dogIds: ['dog-a', 'dog-b'],
    isAccepted: () => false,
    setAccepted: vi.fn(),
    retry: vi.fn(),
    blockedReason: null,
    record: vi.fn(),
    refresh: vi.fn(),
    ...overrides,
  };
}

describe('ClubWaiversSection (MYK9-3064)', () => {
  it('one unticked box per waiver, naming every dog in the entry', async () => {
    const clubWaivers = waivers();
    render(
      <ClubWaiversSection
        clubWaivers={clubWaivers}
        dogNames={['Biscuit', 'Pepper']}
        hostingClubName="Topeka Kennel Club"
      />
    );

    const box = screen.getByRole('checkbox', {
      name: 'I have read Facility and grounds rules and accept it for Biscuit and Pepper.',
    });
    expect(box).not.toBeChecked();
    expect(screen.getByText(/Facility and grounds rules \(version 3\)/)).toBeInTheDocument();

    await userEvent.click(box);
    expect(clubWaivers.setAccepted).toHaveBeenCalledWith('v-3', true);
  });

  it('renders nothing when the show asks for no waiver', () => {
    const { container } = render(
      <ClubWaiversSection clubWaivers={waivers({ status: 'none' })} dogNames={['Biscuit']} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('a failed read offers Try again instead of the boxes', () => {
    const clubWaivers = waivers({ status: 'unavailable' });
    render(<ClubWaiversSection clubWaivers={clubWaivers} dogNames={['Biscuit']} />);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByText(/could not load the club waivers/)).toBeInTheDocument();
  });
});
