import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus } from '@/types/show-registration-types';
import { makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import { groupEntriesByShow } from './groupEntriesByShow';
import { MyShowDogLines } from './MyShowDogLines';

describe('MyShowDogLines', () => {
  it('prints a class refund against the class it was issued for', () => {
    const [group] = groupEntriesByShow(
      toOrders([
        makeRow({
          dogName: 'Juni',
          classes: [
            makeClass({ id: 'a', classId: 'ca', name: 'Container Advanced' }),
            makeClass({
              id: 'b',
              classId: 'cb',
              name: 'Interior Advanced',
              entryStatus: EntryStatus.CANCELLED,
            }),
          ],
        }),
      ])
    );
    render(
      <MyShowDogLines
        dogs={group?.dogs ?? []}
        isShowCancelled={false}
        refunds={{}}
        classRefunds={{ b: { amountCents: 3000, date: null, kind: 'full' } }}
      />
    );

    expect(screen.getByText(/^Interior Advanced: Refunded \$30\.00/)).toBeInTheDocument();
    expect(screen.queryByText(/^Container Advanced:/)).not.toBeInTheDocument();
  });
});
