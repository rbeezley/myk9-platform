import { describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { MockStepRow } from './MockStepRow';

const step = { id: '1.1', text: 'Create a new show.', shouldSee: 'the show listed as a draft.' };

describe('MockStepRow', () => {
  it('toggles once when the step text is clicked, and is named by that text', async () => {
    const onTick = vi.fn();
    render(
      <ul>
        <MockStepRow step={step} ticked={false} onTick={onTick} />
      </ul>
    );

    await userEvent.click(screen.getByText('Create a new show.'));

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith('1.1', true);
    expect(screen.getByRole('checkbox', { name: /^1\.1 Create a new show\./ })).toBeInTheDocument();
  });
});
