import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import ShowPagePreview from '../ShowPagePreview';

vi.mock('../useLandingPreviewData', () => ({
  useLandingPreviewData: () => ({
    isLoading: false,
    data: { show: { id: 'show-1', name: 'Test Show', style: 'monogram' } },
  }),
}));
vi.mock('@/components/shows/ShowDetails/ShowPublicLanding', () => ({
  ShowPublicLanding: ({ show, embedded }: { show: { style: string }; embedded: boolean }) => (
    <div>
      landing in {show.style}
      {embedded ? ', embedded' : ''}
    </div>
  ),
}));

describe('ShowPagePreview (MYK9-3405)', () => {
  it('draws this show in the style being looked at, not the saved one', () => {
    render(<ShowPagePreview showId="show-1" style="heritage" />);
    expect(screen.getByText('landing in heritage, embedded')).toBeInTheDocument();
  });
});
