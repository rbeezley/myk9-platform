import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { SupportQuestionTagSelect } from './SupportQuestionTagSelect';

describe('SupportQuestionTagSelect', () => {
  it('shows the tagged bank question and tags a ticket with one choice', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SupportQuestionTagSelect value="S-06" onChange={onChange} />);

    const trigger = screen.getByRole('combobox', { name: 'Question' });
    expect(trigger).toHaveTextContent('S-06: How do I print scoresheets before the show?');

    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: /New question/ }));
    expect(onChange).toHaveBeenCalledWith('new');
  });

  it('shows an untagged ticket as not tagged yet and clears with null', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SupportQuestionTagSelect value="E-01" onChange={onChange} />);
    await user.click(screen.getByRole('combobox', { name: 'Question' }));
    await user.click(await screen.findByRole('option', { name: 'Not tagged yet' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
