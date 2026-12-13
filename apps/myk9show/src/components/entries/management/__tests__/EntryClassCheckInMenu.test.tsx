/**
 * MYK9-2970: the class line's check-in status is plain text, not a pill. EntryListCard's tests
 * mock the indicator, so this one renders the real one.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryClassCheckInMenu } from '../EntryClassCheckInMenu';
import type { EntryClass, EntryManagementEntry } from '@/types/entry-management-types';

describe('EntryClassCheckInMenu', () => {
  it('draws the status label without a bordered pill', () => {
    render(
      <EntryClassCheckInMenu
        entry={{ id: 'e1', dogName: 'Bean' } as EntryManagementEntry}
        cls={{ id: 'c1', name: 'Novice A', checkInStatus: 'no-status' } as EntryClass}
        trialLabel={undefined}
        onCheckInStatusChange={vi.fn()}
      />
    );

    const trigger = screen.getByRole('button', { name: /change check-in status for Bean/ });
    const pill = trigger.querySelector('div');
    expect(pill).not.toBeNull();
    expect(pill).toHaveClass('border-transparent');
    expect(pill).toHaveClass('bg-transparent');
  });
});
