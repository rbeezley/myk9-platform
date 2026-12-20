import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { WizardFinishSetupList } from '../WizardFinishSetupList';

describe('WizardFinishSetupList (MYK9-3269)', () => {
  it('lists Premium first, then the optional tabs, each linking to its Edit show tab', () => {
    render(<WizardFinishSetupList showId="show-1" onOpen={vi.fn()} />);
    const links = screen.getAllByRole('link');
    expect(links.map(l => l.getAttribute('href'))).toEqual([
      '/shows/show-1?edit=true&editTab=premium',
      '/shows/show-1?edit=true&editTab=waitlist',
      '/shows/show-1?edit=true&editTab=venue',
      '/shows/show-1?edit=true',
      '/shows/show-1',
    ]);
    expect(links[0]).toHaveTextContent('Premium list');
    expect(links[0]).toHaveTextContent('Needed to open');
    for (const link of links.slice(1)) expect(link).toHaveTextContent('Optional');
  });

  it('hands the href to onOpen instead of navigating on a plain click', () => {
    const onOpen = vi.fn();
    render(<WizardFinishSetupList showId="show-1" onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('link', { name: /waitlist/i }));
    expect(onOpen).toHaveBeenCalledWith('/shows/show-1?edit=true&editTab=waitlist');
  });
});
