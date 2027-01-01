import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryFormFooter } from '../EntryFormFooter';

describe('EntryFormFooter', () => {
  it('says what is still due', () => {
    render(<EntryFormFooter totalDollars={90} paidDollars={60} remainingDollars={30} />);
    expect(screen.getByText('$30 still due')).toBeInTheDocument();
  });

  it('says Paid in full when the money received covers the form', () => {
    render(<EntryFormFooter totalDollars={90} paidDollars={90} remainingDollars={0} />);
    expect(screen.getByText('Paid in full')).toBeInTheDocument();
  });

  it('says Nothing due, not Paid in full, on a form that owes nothing and was paid nothing (MYK9-3905)', () => {
    render(<EntryFormFooter totalDollars={0} paidDollars={0} remainingDollars={0} />);
    expect(screen.getByText('Nothing due')).toBeInTheDocument();
    expect(screen.queryByText('Paid in full')).toBeNull();
  });
});
