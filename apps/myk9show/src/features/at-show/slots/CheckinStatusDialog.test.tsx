import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { CheckInIndicator } from '@myk9/ringside';
import { CheckinStatusDialog } from './CheckinStatusDialog';

const tiles = () =>
  within(screen.getByRole('group', { name: 'Status options' })).getAllByRole('button');

describe('CheckinStatusDialog', () => {
  it("renders and selects each choice through the entry card's words", async () => {
    const onStatusChange = vi.fn();
    const { user } = render(
      <CheckinStatusDialog
        isOpen
        onClose={vi.fn()}
        onStatusChange={onStatusChange}
        dogInfo={{ armband: 101, callName: 'Piper', handler: 'Jane Handler' }}
        showRingManagement
      />
    );

    // MYK9-2460: the two tiles the card's button names say the card's words.
    expect(screen.getByRole('button', { name: 'Checked in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not checked in' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Checked-in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'No Status' })).not.toBeInTheDocument();
    expect(tiles()).toHaveLength(7);

    await user.click(screen.getByRole('button', { name: 'Come to gate' }));
    expect(onStatusChange).toHaveBeenCalledWith('come-to-gate');
  });

  it("marks only the dog's current status as selected", () => {
    render(
      <CheckinStatusDialog
        isOpen
        onClose={vi.fn()}
        onStatusChange={vi.fn()}
        dogInfo={{ armband: 101, callName: 'Piper', handler: 'Jane Handler' }}
        currentStatus="at-gate"
      />
    );

    expect(screen.getByRole('button', { name: /At gate/ })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('group', { name: 'Status options' })).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();
    expect(document.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
  });

  it('asks before Pulled, naming the dog and class, and writes only after Pull', async () => {
    const onStatusChange = vi.fn();
    const { user } = render(
      <CheckinStatusDialog
        isOpen
        onClose={vi.fn()}
        onStatusChange={onStatusChange}
        dogInfo={{ armband: 101, callName: 'Abby', handler: 'Jane Handler' }}
        className="Interior Novice A"
      />
    );

    await user.click(screen.getByRole('button', { name: 'Pulled at the show' }));
    expect(await screen.findByText('Pull Abby from Interior Novice A?')).toBeInTheDocument();
    expect(onStatusChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Pull' }));
    expect(onStatusChange).toHaveBeenCalledWith('pulled');
  });

  it('writes nothing when the Pulled confirmation is cancelled', async () => {
    const onStatusChange = vi.fn();
    const { user } = render(
      <CheckinStatusDialog
        isOpen
        onClose={vi.fn()}
        onStatusChange={onStatusChange}
        dogInfo={{ armband: 101, callName: 'Abby', handler: 'Jane Handler' }}
        className="Interior Novice A"
      />
    );

    await user.click(screen.getByRole('button', { name: 'Pulled at the show' }));
    await screen.findByText('Pull Abby from Interior Novice A?');
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' })
    );

    expect(onStatusChange).not.toHaveBeenCalled();
  });

  it('offers an exhibitor only the statuses self check-in accepts (MYK9-1807)', () => {
    render(
      <CheckinStatusDialog
        isOpen
        onClose={vi.fn()}
        onStatusChange={vi.fn()}
        dogInfo={{ armband: 101, callName: 'Piper', handler: 'Jane Handler' }}
        showRingManagement
        selfCheckinOnly
      />
    );

    expect(tiles()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Come to gate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /In the ring/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Completed/i })).not.toBeInTheDocument();
  });

  it('keeps the staff list for a viewer who is not self-check-in only', () => {
    render(
      <CheckinStatusDialog
        isOpen
        onClose={vi.fn()}
        onStatusChange={vi.fn()}
        dogInfo={{ armband: 101, callName: 'Piper', handler: 'Jane Handler' }}
      />
    );

    expect(tiles()).toHaveLength(6);
    expect(screen.getByRole('button', { name: 'Come to gate' })).toBeInTheDocument();
  });

  // MYK9-3645: the tile a steward taps looks like the card they see afterwards.
  it.each(['no-status', 'checked-in', 'conflict', 'pulled', 'at-gate', 'come-to-gate', 'in-ring'])(
    "draws the entry card's icon, colour and word on the %s tile",
    status => {
      const card = render(<CheckInIndicator status={status} />);
      const indicator = card.getByTestId('check-in-indicator');
      const label = indicator.textContent ?? '';
      const paths = indicator.querySelector('svg')!.innerHTML;
      const colorClass = [...indicator.classList].find(name => name.startsWith('text-'))!;
      card.unmount();

      render(
        <CheckinStatusDialog
          isOpen
          onClose={vi.fn()}
          onStatusChange={vi.fn()}
          dogInfo={{ armband: 101, callName: 'Piper', handler: 'Jane Handler' }}
          showRingManagement
        />
      );
      const tile = screen.getByRole('button', { name: label });
      const icon = tile.querySelector('svg')!;
      expect(icon.innerHTML).toBe(paths);
      expect(icon.parentElement).toHaveClass(colorClass);
    }
  );
});
