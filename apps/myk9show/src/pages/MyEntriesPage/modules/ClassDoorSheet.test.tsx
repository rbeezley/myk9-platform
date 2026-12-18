import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { ClassDoorSheet } from './ClassDoorSheet';

function renderDoor(overrides: Partial<React.ComponentProps<typeof ClassDoorSheet>> = {}) {
  const props = {
    open: true,
    onOpenChange: vi.fn(),
    dogName: 'Rio',
    className: 'Novice Interior',
    classWhen: 'Sat · Trial 1',
    onMoveClass: vi.fn(),
    onChangeHandler: vi.fn(),
    onTakeOut: vi.fn(),
    ...overrides,
  };
  render(<ClassDoorSheet {...props} />);
  return props;
}

describe('ClassDoorSheet (MYK9-3180)', () => {
  it('names each choice and says what it does, refund wording included', () => {
    renderDoor();

    expect(screen.getByText('Change or leave this class')).toBeInTheDocument();
    expect(screen.getByText(/Rio is not withdrawn/)).toBeInTheDocument();
    expect(screen.getByText(/No fee change/)).toBeInTheDocument();
    expect(screen.getByText(/Refunds are at the club's discretion/)).toBeInTheDocument();
  });

  it.each([
    ['Move to a different class', 'onMoveClass'],
    ['Change who handles Rio', 'onChangeHandler'],
    ['Pull or withdraw Rio', 'onTakeOut'],
  ] as const)('%s closes the door and runs only its own action', async (title, key) => {
    const props = renderDoor();

    await userEvent.setup().click(screen.getByRole('button', { name: new RegExp(`^${title}`) }));

    expect(props[key]).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    for (const other of ['onMoveClass', 'onChangeHandler', 'onTakeOut'] as const) {
      if (other !== key) expect(props[other]).not.toHaveBeenCalled();
    }
  });

  it('leaves out a choice that is not available', () => {
    renderDoor({ onMoveClass: undefined, onChangeHandler: undefined });

    expect(screen.queryByText('Move to a different class')).not.toBeInTheDocument();
    expect(screen.queryByText(/Change who handles/)).not.toBeInTheDocument();
    expect(screen.getByText(/Pull or withdraw Rio/)).toBeInTheDocument();
  });
});
