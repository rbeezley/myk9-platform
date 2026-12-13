import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ListViewMenu } from '../ListViewMenu';
import { VIEW_MODES } from '@/pages/browseShowsViewModes';

describe('ListViewMenu', () => {
  it('names the current view on one button and keeps every view reachable', async () => {
    const onChange = vi.fn();
    const { user } = render(<ListViewMenu modes={VIEW_MODES} active="cards" onChange={onChange} />);

    const button = screen.getByRole('button', { name: /view as:\s*cards/i });
    expect(button).toHaveClass('h-11');
    await user.click(button);
    for (const label of ['Cards', 'Table', 'Calendar', 'Map']) {
      expect(await screen.findByRole('menuitemradio', { name: label })).toBeInTheDocument();
    }
    await user.click(screen.getByRole('menuitemradio', { name: 'Map' }));
    expect(onChange).toHaveBeenCalledWith('map');
  });

  it('renders nothing for a single view', () => {
    render(<ListViewMenu modes={[VIEW_MODES[0]!]} active="cards" onChange={vi.fn()} />);
    expect(screen.queryByTestId('view-menu')).not.toBeInTheDocument();
  });
});
