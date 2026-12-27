/**
 * MYK9-3657: scrolling by hand reaches every section, including the lazy ones that have no height
 * until they are reached.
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

/** A 500px panel over a 1000px first section; the two after it are still empty. */
function layOut() {
  const scroller = screen.getByTestId('scroller');
  Object.defineProperties(scroller, {
    clientHeight: { configurable: true, value: 500 },
    scrollHeight: { configurable: true, value: 1000 },
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const top = this === scroller ? 0 : this.id === 'panel-section-basic' ? 0 : 1000;
    const height = this === scroller ? 500 : this.id === 'panel-section-basic' ? 1000 : 0;
    const at = this === scroller ? 0 : top - scroller.scrollTop;
    return { top: at, bottom: at + height, height } as DOMRect;
  });
  return scroller;
}

describe('usePanelSections scrolling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads the empty sections once the secretary scrolls to the end', () => {
    render(<Panel />);
    const scroller = layOut();

    scroller.scrollTop = 200;
    fireEvent.scroll(scroller);
    expect(screen.queryByText('venue loaded')).not.toBeInTheDocument();

    scroller.scrollTop = 500;
    fireEvent.scroll(scroller);
    expect(screen.getByText('venue loaded')).toBeInTheDocument();
    expect(screen.getByText('premium loaded')).toBeInTheDocument();
  });
});
