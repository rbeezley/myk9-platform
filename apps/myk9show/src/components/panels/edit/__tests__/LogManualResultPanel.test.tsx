/** MYK9-3390/3391: the hand-entry form records only what the owner chooses. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import LogManualResultPanel from '../LogManualResultPanel';

const { save } = vi.hoisted(() => ({ save: vi.fn() }));

vi.mock('@/hooks/queries/useManualResultsDatabase', () => ({
  useCreateManualResultMutation: () => ({ mutateAsync: save }),
}));
vi.mock('@/hooks/queries/useSportTemplates', () => ({
  useSportTemplatesQuery: () => ({
    data: [
      {
        id: 'ukc',
        sport_code: 'ukc-nosework',
        elements: ['Container', 'Handler Discrimination'],
        levels: ['Novice'],
      },
    ],
  }),
}));

async function choose(user: ReturnType<typeof userEvent.setup>, field: RegExp, option: string) {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: option }));
}

async function fillUkcRun(user: ReturnType<typeof userEvent.setup>) {
  await choose(user, /organization/i, 'UKC');
  await choose(user, /sport/i, 'Nosework');
  await choose(user, /element/i, 'Container');
  await choose(user, /level/i, 'Novice');
  await user.type(screen.getByLabelText(/show name/i), 'Spring Trial');
}

describe('LogManualResultPanel', () => {
  beforeEach(() => {
    save.mockReset();
  });

  const open = () =>
    render(<LogManualResultPanel open onClose={vi.fn()} dogId="d1" ownerId="o1" />);

  it('saves nothing until the owner says what happened', async () => {
    const user = userEvent.setup();
    open();
    await fillUkcRun(user);
    await user.click(screen.getByRole('button', { name: 'Log Result' }));

    expect(await screen.findByText('Choose what happened')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('records the chosen result and UKC section', async () => {
    const user = userEvent.setup();
    open();
    await fillUkcRun(user);
    await choose(user, /section/i, 'B');
    await choose(user, /result/i, 'Not Qualified (NQ)');
    await user.click(screen.getByRole('button', { name: 'Log Result' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ result_status: 'nq', section: 'B', placement: null })
      )
    );
  });
});
