import { describe, expect, it, vi } from 'vitest';

import { render, screen } from '@/test/utils/testUtils';
import {
  FocusedClassResultsDataProvider,
  useFocusedClassResultsData,
} from './FocusedClassResultsData';

const read = vi.hoisted(() => ({
  calls: [] as Array<{ showId: string; paperwork: unknown; returnTo: string }>,
}));
vi.mock('@/features/results-tab/useResultsTabData', () => ({
  useResultsRowsFromPaperwork: (showId: string, paperwork: unknown, returnTo: string) => {
    read.calls.push({ showId, paperwork, returnTo });
    return { readState: 'ready', rows: [] };
  },
}));

function ReadState() {
  return <p>{useFocusedClassResultsData().readState}</p>;
}

describe('FocusedClassResultsDataProvider (MYK9-2693, D1)', () => {
  it("builds the rows from Show Desk's own paperwork read, print links against the desk path", () => {
    read.calls.length = 0;
    const deskPaperwork = { byClassId: new Map() };
    render(
      <FocusedClassResultsDataProvider showId="show-1" paperwork={deskPaperwork as never}>
        <ReadState />
      </FocusedClassResultsDataProvider>,
      { initialRoute: '/shows/show-1?day=2026-07-20&focus=c1&anchor=c1' }
    );
    expect(screen.getByText('ready')).toBeInTheDocument();
    // The very object Show Desk read: no second paperwork read or print-record sync.
    expect(read.calls.at(-1)?.paperwork).toBe(deskPaperwork);
    expect(read.calls.at(-1)).toMatchObject({ showId: 'show-1', returnTo: '/shows/show-1' });
  });

  it('refuses to render a finished class with no read above it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<ReadState />)).toThrow(/FocusedClassResultsDataProvider/);
  });
});
