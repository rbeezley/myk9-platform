import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MonogramSectionHead } from '../components/MonogramSectionHead';

describe('MonogramSectionHead', () => {
  it('renders the eyebrow text', () => {
    const { getByText } = render(
      <MonogramSectionHead eyebrow="Trial particulars" title="All the facts" />
    );
    expect(getByText('Trial particulars')).toBeInTheDocument();
  });

  it('accepts a styled title fragment', () => {
    const { container } = render(
      <MonogramSectionHead
        title={
          <>
            All the <em>facts</em>
          </>
        }
      />
    );
    expect(container.querySelector('h2 em')?.textContent).toBe('facts');
  });

  it('renders the title as an h2 over the gold rule', () => {
    const { container } = render(<MonogramSectionHead title="A welcome" />);
    expect(container.querySelector('h2')?.textContent).toBe('A welcome');
    expect(container.querySelector('.mg-section__head .mg-goldrule')).not.toBeNull();
  });
});
