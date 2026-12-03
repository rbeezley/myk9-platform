import { describe, expect, it, vi } from 'vitest';

import { render, screen } from '@/test/utils/testUtils';
import {
  FocusedClassResultsDataProvider,
  useFocusedClassResultsData,
} from './FocusedClassResultsData';

const read = vi.hoisted(() => ({ calls: [] as Array<{ showId: string; returnTo?: string }> }));
vi.mock('@/features/results-tab/useResultsTabData', () => ({
  useResultsTabData: (showId: string, options: { returnTo?: string } = {}) => {
    read.calls.push({ showId, ...options });
    return { readState: 'ready', rows: [] };
  },
}));

function ReadState() {
  return <p>{useFocusedClassResultsData().readState}</p>;
}

describe('FocusedClassResultsDataProvider (MYK9-2693, D1)', () => {
  it('builds print links against the desk path, so a change of focus or filter rebuilds nothing', () => {
    read.calls.length = 0;
    render(
      <FocusedClassResultsDataProvider showId="show-1">
        <ReadState />
      </FocusedClassResultsDataProvider>,
      { initialRoute: '/shows/show-1?day=2026-07-20&focus=c1&anchor=c1' }
    );
    expect(screen.getByText('ready')).toBeInTheDocument();
    expect(read.calls.at(-1)).toEqual({ showId: 'show-1', returnTo: '/shows/show-1' });
  });

  it('refuses to render a finished class with no read above it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<ReadState />)).toThrow(/FocusedClassResultsDataProvider/);
  });
});
