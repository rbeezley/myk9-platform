import { describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';

import { render, screen } from '@/test/utils/testUtils';
import type { ResultsClassRow } from './buildResultsClassRows';
import { ClassResultsTable } from './ClassResultsTable';

vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canOperate: true }),
}));

const row = fromPartial<ResultsClassRow>({
  id: 'c1',
  entries: [
    {
      entryId: 'e1',
      armband: '101',
      dogName: 'Scout',
      handlerName: 'Pat Lee',
      resultLabel: 'Q',
      timeLabel: '1:02.34',
      faults: 2,
    },
  ],
});

describe('ClassResultsTable on a phone (MYK9-2693)', () => {
  it('keeps the fault count under the result when the Faults column is hidden', () => {
    render(<ClassResultsTable showId="show-1" row={row} />);
    const line = screen.getByText('Faults 2');
    expect(line).toHaveClass('sm:hidden');
    expect(screen.getByRole('columnheader', { name: 'Faults' })).toHaveClass(
      'hidden',
      'sm:table-cell'
    );
  });
});
