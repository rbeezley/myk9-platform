import { describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { ClubWaiversSection } from '../ClubWaiversSection';
import type { WizardClubWaivers } from '@/features/waivers/useWizardClubWaivers';

function waivers(overrides: Partial<WizardClubWaivers> = {}): WizardClubWaivers {
  return {
    mode: 'online',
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
    signedName: '',
    setSignedName: vi.fn(),
    tickedVersionIds: [],
    setTicked: vi.fn(),
    retry: vi.fn(),
    blockedReason: null,
    record: vi.fn(),
    refresh: vi.fn(),
    ...overrides,
  };
}

describe('ClubWaiversSection (MYK9-3064)', () => {
  it('shows each waiver, then one empty name field that signs them all for every dog', async () => {
    const clubWaivers = waivers();
    render(
      <ClubWaiversSection
        clubWaivers={clubWaivers}
        dogNames={['Biscuit', 'Pepper']}
        hostingClubName="Topeka Kennel Club"
      />
    );

    expect(screen.getByText(/Facility and grounds rules \(version 3\)/)).toBeInTheDocument();
    const field = screen.getByRole('textbox', { name: 'Type your full name to sign' });
    expect(field).toHaveValue('');
    // The browser never fills the signature in from a saved profile.
    expect(field).toHaveAttribute('autocomplete', 'off');
    expect(field).toHaveAccessibleDescription(
      'By typing your name, you accept Facility and grounds rules for Biscuit and Pepper.'
    );
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    await userEvent.type(field, 'P');
    expect(clubWaivers.setSignedName).toHaveBeenCalledWith('P');
  });

  it('renders nothing when the show asks for no waiver', () => {
    const { container } = render(
      <ClubWaiversSection clubWaivers={waivers({ status: 'none' })} dogNames={['Biscuit']} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('a failed read offers Try again instead of the signature', () => {
    const clubWaivers = waivers({ status: 'unavailable' });
    render(<ClubWaiversSection clubWaivers={clubWaivers} dogNames={['Biscuit']} />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText(/could not load the club waivers/)).toBeInTheDocument();
  });

  it('staff keying a paper form get one unticked box per waiver naming the owner (part 3b)', async () => {
    const clubWaivers = waivers({ mode: 'paper' });
    render(
      <ClubWaiversSection
        clubWaivers={clubWaivers}
        dogNames={['Biscuit']}
        hostingClubName="Topeka Kennel Club"
        ownerName="Jane Smith"
      />
    );

    const box = screen.getByRole('checkbox', {
      name: "I have Jane Smith's signed paper copy of Facility and grounds rules (version 3).",
    });
    expect(box).not.toBeChecked();
    expect(screen.getByText("I have Jane Smith's signed paper copy of this waiver.")).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    await userEvent.click(box);
    expect(clubWaivers.setTicked).toHaveBeenCalledWith('v-3', true);
  });

  it('a desk that has not read the list shows nothing', () => {
    const { container } = render(
      <ClubWaiversSection
        clubWaivers={waivers({ mode: 'paper', status: 'unread' })}
        dogNames={[]}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
