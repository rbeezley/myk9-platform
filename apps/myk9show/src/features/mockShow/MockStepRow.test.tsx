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

  it('links a mapped step to its guide section in a new tab, and ticks nothing when clicked', async () => {
    const onTick = vi.fn();
    render(
      <ul>
        <MockStepRow step={step} ticked={false} onTick={onTick} />
      </ul>
    );

    const link = screen.getByRole('link', { name: /Stuck on step 1\.1\?/ });
    expect(link).toHaveAttribute(
      'href',
      'https://help.myk9show.com/guides/secretary-guide#1--create-a-show-its-trials-and-its-classes'
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link.closest('label')).toBeNull();
  });

  it('shows no guide link on a step with no guide section', () => {
    render(
      <ul>
        <MockStepRow
          step={{ id: '1.8', text: 'Read the whole show against the past premium.' }}
          ticked={false}
          onTick={vi.fn()}
        />
      </ul>
    );

    expect(screen.queryByRole('link')).toBeNull();
  });
});
