/**
 * MYK9-3657: a section loads once it is the current one. Scrolling by hand reaches them all, and
 * one that is only visible below the current section stays unloaded.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { render, screen } from '@/test/utils/testUtils';
import { usePanelSections } from '../usePanelSections';

const IDS = ['basic', 'venue', 'premium'] as const;

function Panel() {
  const { containerRef, visited } = usePanelSections(IDS);
  return (
    <div style={{ overflowY: 'auto' }} data-testid="scroller">
      <div ref={containerRef}>
        {IDS.map(id => (
          <section key={id} id={`panel-section-${id}`}>
            {visited.has(id) ? `${id} loaded` : null}
          </section>
        ))}
      </div>
    </div>
  );
}

/** A 500px panel: a 1000px first section, then two empty ones below it. */
function layOut() {
  const scroller = screen.getByTestId('scroller');
  Object.defineProperties(scroller, {
    clientHeight: { configurable: true, value: 500 },
    scrollHeight: { configurable: true, value: 1500 },
  });
  const tops: Record<string, number> = {
    'panel-section-basic': 0,
    'panel-section-venue': 1000,
    'panel-section-premium': 1300,
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this === scroller) return { top: 0, bottom: 500, height: 500 } as DOMRect;
    const top = (tops[this.id] ?? 0) - scroller.scrollTop;
    return { top, bottom: top, height: 0 } as DOMRect;
  });
  return scroller;
}

describe('usePanelSections scrolling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads each section as it becomes current, not while it is only visible', () => {
    render(<Panel />);
    const scroller = layOut();

    // Venue is on screen, low down: not current, so not loaded.
    scroller.scrollTop = 600;
    fireEvent.scroll(scroller);
    expect(screen.queryByText('venue loaded')).not.toBeInTheDocument();

    scroller.scrollTop = 850;
    fireEvent.scroll(scroller);
    expect(screen.getByText('venue loaded')).toBeInTheDocument();
    expect(screen.queryByText('premium loaded')).not.toBeInTheDocument();

    // The end of the scroll belongs to the last section.
    scroller.scrollTop = 1000;
    fireEvent.scroll(scroller);
    expect(screen.getByText('premium loaded')).toBeInTheDocument();
  });
});
