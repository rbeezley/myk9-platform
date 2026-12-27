import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import Home from '@/pages/Home';

vi.mock('@/features/show-today/ShowTodayBanner', () => ({
  ShowTodayBanner: () => null,
}));
vi.mock('@/hooks/queries/usePlatformFeeRates', () => ({
  usePlatformFeeRatesQuery: () => ({ rates: null, state: 'loading' }),
}));

describe('Home branding copy', () => {
  it('keeps the four facts and the RyKris story with the founder’s dogs', () => {
    const { container } = render(<Home />, { initialRoute: '/' });
    expect(container.querySelectorAll('#facts .fact')).toHaveLength(4);
    expect(container.querySelector('#facts')).toHaveTextContent('mySWT and myNWT');
    for (const heading of container.querySelectorAll('#facts b, #how p b')) {
      expect(heading.nextSibling?.textContent).toMatch(/^\s/);
    }
    expect(screen.getAllByText(/myK9Q/)).toHaveLength(1);
    expect(screen.getByText('Our story').closest('section')).toHaveAttribute('id', 'about');
    expect(screen.getByText(/Meet Ziva/)).toHaveTextContent('Tera');
  });
});
