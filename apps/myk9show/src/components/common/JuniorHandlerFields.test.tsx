import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { JuniorHandlerFields } from './JuniorHandlerFields';

// The stored-value inputs are only shown on the person's own account page; the other host is
// writeOnly. So the blank-field hint speaks to the reader (MYK9-3873).
describe('JuniorHandlerFields', () => {
  it('speaks to the reader about a number they may not have', () => {
    render(
      <JuniorHandlerFields
        dateOfBirth=""
        juniorHandlerNumbers={{}}
        onDateOfBirthChange={vi.fn()}
        onJuniorHandlerNumberChange={vi.fn()}
      />
    );
    const numbers = screen.getAllByPlaceholderText("Leave blank if you don't have one");
    expect(numbers.length).toBeGreaterThan(0);
  });
});
