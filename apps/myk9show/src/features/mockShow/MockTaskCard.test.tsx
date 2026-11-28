import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { MockTaskCard } from './MockTaskCard';
import { MOCK_SHOW_TASKS } from './mockShowSheet';

vi.mock('./MockNoteBox', () => ({ MockNoteBox: () => <div>note box</div> }));

const task = MOCK_SHOW_TASKS[2]!;

function setup(overrides: Partial<Parameters<typeof MockTaskCard>[0]> = {}) {
  const onTick = vi.fn();
  const onMinutes = vi.fn();
  const view = render(
    <MockTaskCard
      task={task}
      ticks={{}}
      minutes={{ minutes: 20, accessMinutes: 5 }}
      ticket={null}
      onTick={onTick}
      onMinutes={onMinutes}
      {...overrides}
    />
  );
  return { ...view, onTick, onMinutes };
}

describe('MockTaskCard', () => {
  it('has one tick per step and says how many are ticked', () => {
    setup({ ticks: { '3.1': true, '3.2': true } });

    expect(screen.getAllByRole('checkbox')).toHaveLength(task.steps.length);
    expect(screen.getByText('2 of 9')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^3\.1 / })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^3\.3 / })).not.toBeChecked();
    expect(screen.getAllByText('You should see')).toHaveLength(9);
  });

  it('ticks the one step clicked, once, by its id', async () => {
    const { user, onTick } = setup();

    await user.click(screen.getByRole('checkbox', { name: /^3\.4 / }));

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith('3.4', true);
  });

  it('reports only the field that changed, and only when it changed', async () => {
    const { user, onMinutes } = setup();

    const access = screen.getByLabelText('Minutes in your Access program (roughly)');
    await user.clear(access);
    await user.type(access, '12');
    expect(onMinutes).not.toHaveBeenCalled();
    await user.tab();
    expect(onMinutes).toHaveBeenCalledTimes(1);
    expect(onMinutes).toHaveBeenCalledWith('accessMinutes', 12);

    const ours = screen.getByLabelText('Minutes it took');
    await user.click(ours);
    await user.tab();
    expect(onMinutes).toHaveBeenCalledTimes(1);
  });

  it('shows no count until the saved ticks have loaded', () => {
    setup({ countsLoaded: false });
    expect(screen.queryByText('0 of 9')).not.toBeInTheDocument();
  });

  it('refuses junk minutes with a message and saves nothing', async () => {
    const { user, onMinutes } = setup({ minutes: { minutes: null, accessMinutes: null } });

    await user.type(screen.getByLabelText('Minutes it took'), '-5');
    await user.tab();

    expect(await screen.findByText('Type the minutes as a number, like 20.')).toBeInTheDocument();
    expect(onMinutes).not.toHaveBeenCalled();
  });

  it('takes whole minutes only', async () => {
    const { user, onMinutes } = setup({ minutes: { minutes: null, accessMinutes: null } });

    await user.type(screen.getByLabelText('Minutes it took'), '2.5');
    await user.tab();

    expect(await screen.findByText('Type the minutes as a number, like 20.')).toBeInTheDocument();
    expect(onMinutes).not.toHaveBeenCalled();
  });

  it('locks every tick and minutes box until the saved progress has loaded', async () => {
    const { user, onTick } = setup({ disabled: true });

    await user.click(screen.getByRole('checkbox', { name: /^3\.1 / }));
    expect(screen.getByLabelText('Minutes it took')).toBeDisabled();
    expect(screen.getByLabelText('Minutes in your Access program (roughly)')).toBeDisabled();
    expect(onTick).not.toHaveBeenCalled();
  });

  it('shows "Asking for your club" with ticks and a note box but no minutes', () => {
    setup({
      task: {
        number: 0,
        name: 'Asking for your club',
        steps: [{ id: '0.1', text: 'I found where to add my club.' }],
      },
    });

    expect(screen.getByLabelText('Asking for your club: 0 of 1 steps ticked')).toBeInTheDocument();
    expect(screen.getByText('0 of 1')).toBeInTheDocument();
    expect(screen.queryByLabelText('Minutes it took')).not.toBeInTheDocument();
    expect(screen.getByText('note box')).toBeInTheDocument();
  });
});
