import { describe, expect, it } from 'vitest';
import { clubShowsStat } from '../useClubShows';

const retry = () => undefined;

describe('clubShowsStat (MYK9-3005)', () => {
  it('never prompts to add a show when the club has none', () => {
    const stat = clubShowsStat({ upcoming: [], past: [], status: 'ready', retry });
    expect(stat.value).toBe('0');
    expect(stat.detail1).toBe('No shows yet');
    expect(stat.detail2).toBe('');
  });

  it('shows upcoming and completed counts when shows exist', () => {
    const show = { id: 's', name: 'n', date: '2026-01-01', location: '', description: '' };
    const stat = clubShowsStat({ upcoming: [show], past: [], status: 'ready', retry });
    expect(stat.detail1).toBe('Upcoming: 1');
    expect(stat.detail2).toBe('Completed: 0');
  });

  it('shows no count while the list is unsettled', () => {
    const stat = clubShowsStat({ upcoming: [], past: [], status: 'loading', retry });
    expect(stat.value).toBe('—');
  });
});
