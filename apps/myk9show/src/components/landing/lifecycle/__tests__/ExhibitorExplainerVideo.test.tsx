import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ExhibitorExplainerVideo } from '../ExhibitorExplainerVideo';

describe('ExhibitorExplainerVideo', () => {
  // MYK9-2517 (owner, 2026-11-27): a show is not paperless, so the page never promises that.
  it('shows the exhibitor heading and never says paperwork or paperless', () => {
    const { container } = render(<ExhibitorExplainerVideo />);
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Enter, run and see your results from your phone.',
      })
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/paperwork|paperless/i);
  });

  it('downloads nothing until play, and ships captions', () => {
    const { container } = render(<ExhibitorExplainerVideo />);
    const video = container.querySelector('video');
    expect(video).toHaveAttribute('preload', 'none');
    expect(video).toHaveAttribute('poster', '/landing/exhibitor-explainer-poster.jpg');
    expect(container.querySelector('source')).toHaveAttribute(
      'src',
      '/landing/exhibitor-explainer.mp4'
    );
    expect(container.querySelector('track')).toHaveAttribute(
      'src',
      '/landing/exhibitor-explainer.vtt'
    );
  });
});
