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

describe('ShowHeader on a phone (MYK9-2969)', () => {
  it('offers a 44px back link to the list beside the name, shown below md only (MYK9-3247: the workbench has no breadcrumb row)', () => {
    render(
      <MemoryRouter>
        <ShowHeader name="Test Show" backHref="/shows" entryCount={null} controls={null} />
      </MemoryRouter>
    );
    const back = screen.getByRole('link', { name: 'Back to Shows' });
    expect(back).toHaveAttribute('href', '/shows');
    expect(back).toHaveClass('h-11', 'w-11', 'md:hidden');
  });

  it('names Show Desk when the chevron goes there instead of the list (MYK9-3056)', () => {
    render(
      <MemoryRouter>
        <ShowHeader
          name="Test Show"
          backHref="/shows/s1"
          backLabel="Back to Show Desk"
          entryCount={null}
          controls={null}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Back to Show Desk' })).toHaveAttribute(
      'href',
      '/shows/s1'
    );
  });

  it('draws no back link, and keeps the host club visible, when no back target is given', () => {
    renderHeader();
    expect(screen.queryByRole('link', { name: 'Back to Shows' })).toBeNull();
    expect(screen.getByText('Bergen KC')).not.toHaveClass('max-md:hidden');
  });

  it('hides the host club below md when the back link stands in for the breadcrumb', () => {
    render(
      <MemoryRouter>
        <ShowHeader
          name="Test Show"
          parent={parent}
          backHref="/shows"
          entryCount={null}
          controls={null}
        />
      </MemoryRouter>
    );
    expect(screen.getByText('Bergen KC')).toHaveClass('max-md:hidden');
  });
});
