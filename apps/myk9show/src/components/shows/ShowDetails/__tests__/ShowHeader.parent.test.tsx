import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ShowHeader } from '../ShowHeader';

const parent = { label: 'Bergen KC', href: '/clubs/club-1' };

function renderHeader(linkParent?: boolean) {
  render(
    <MemoryRouter>
      <ShowHeader
        name="Test Show"
        parent={parent}
        {...(linkParent === undefined ? {} : { linkParent })}
        entryCount={null}
        controls={null}
      />
    </MemoryRouter>
  );
}

describe('ShowHeader host club', () => {
  it('is plain text by default, as the secretary sees it (one line, no 44px target)', () => {
    renderHeader();
    expect(screen.getByText('Bergen KC')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Bergen KC' })).toBeNull();
  });

  it('is a link for the exhibitor when the viewer may follow it', () => {
    renderHeader(true);
    expect(screen.getByRole('link', { name: 'Bergen KC' })).toHaveAttribute(
      'href',
      '/clubs/club-1'
    );
  });

  it('stays plain text when the club has no href, even when links are on', () => {
    render(
      <MemoryRouter>
        <ShowHeader
          name="Test Show"
          parent={{ label: 'Bergen KC' }}
          linkParent
          entryCount={null}
          controls={null}
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole('link', { name: 'Bergen KC' })).toBeNull();
  });

  it('shows no entry count when it is null', () => {
    renderHeader();
    expect(screen.queryByText(/entr(y|ies)$/)).toBeNull();
  });
});
