import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { useUnpinWhenTooTall } from './useUnpinWhenTooTall';

function Rows() {
  const [ref, tooTall] = useUnpinWhenTooTall();
  return <div ref={ref}>{tooTall ? 'unpinned' : 'pinned'}</div>;
}

describe('useUnpinWhenTooTall (MYK9-3885)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [0.4, 'pinned'],
    [0.6, 'unpinned'],
  ])('rows taking %s of the screen are %s', (share, expected) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: window.innerHeight * share,
    } as DOMRect);
    render(<Rows />);
    expect(screen.getByText(expected)).toBeInTheDocument();
  });
});
