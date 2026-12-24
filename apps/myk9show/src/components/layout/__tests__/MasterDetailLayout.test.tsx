import { describe, it, expect, vi } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import { useDefaultLayout } from 'react-resizable-panels';
import { MasterDetailLayout } from '../MasterDetailLayout';
import { readSavedListPercent } from '../masterDetailStorage';
import { useEmbeddedDetail } from '../embeddedDetail';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';

function Detail() {
  return <p>{useEmbeddedDetail() ? 'detail:embedded' : 'detail:page'}</p>;
}

const renderLayout = (detail: React.ReactNode) =>
  render(
    <MasterDetailLayout
      id="test"
      listLabel="Test list"
      detailLabel="Test detail"
      listHeader={<p>the filters</p>}
      list={<p>the list</p>}
      detail={detail}
    />
  );

describe('MasterDetailLayout', () => {
  it('shows only the list, with no panes, when nothing is open', () => {
    mockViewportWidth(1600);
    renderLayout(null);
    expect(screen.getByText('the filters')).toBeInTheDocument();
    expect(screen.getByText('the list')).toBeInTheDocument();
    expect(screen.queryByTestId('master-detail-layout')).not.toBeInTheDocument();
  });

  it('shows list and detail side by side at lg, with the detail told it is embedded', () => {
    mockViewportWidth(1024);
    renderLayout(<Detail />);
    expect(screen.getByTestId('master-detail-layout')).toBeInTheDocument();
    const list = screen.getByRole('region', { name: 'Test list' });
    expect(list).toHaveTextContent('the list');
    // The filters sit outside the scrolling rows, so they stay put while the rows scroll.
    expect(screen.getByText('the list').closest('.overflow-y-auto')).not.toContainElement(
      screen.getByText('the filters')
    );
    expect(list).toContainElement(screen.getByText('the filters'));
    expect(screen.getByRole('region', { name: 'Test detail' })).toHaveTextContent(
      'detail:embedded'
    );
  });

  it('keeps the page hop below lg: the detail replaces the list and is not embedded', () => {
    mockViewportWidth(1023);
    renderLayout(<Detail />);
    expect(screen.getByText('detail:page')).toBeInTheDocument();
    expect(screen.queryByText('the list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('master-detail-layout')).not.toBeInTheDocument();
  });
});

describe('readSavedListPercent', () => {
  // Pinned against the installed library: the key and shape are what `useDefaultLayout` writes.
  it('reads back the list share the panels saved', () => {
    const { result } = renderHook(() =>
      useDefaultLayout({
        id: 'myk9:master-detail:shows',
        panelIds: ['list', 'detail'],
        storage: localStorage,
        debounceSaveMs: 0,
      })
    );
    result.current.onLayoutChanged({ list: 27.5, detail: 72.5 }, {
      isUserInteraction: true,
    } as never);

    expect(readSavedListPercent('shows')).toBe(27.5);
    expect(readSavedListPercent('dogs')).toBeNull();
  });

  it('is null for a value it cannot use', () => {
    localStorage.setItem(
      'react-resizable-panels:myk9:master-detail:shows:list:detail',
      '{not json'
    );
    expect(readSavedListPercent('shows')).toBeNull();
    localStorage.setItem(
      'react-resizable-panels:myk9:master-detail:shows:list:detail',
      JSON.stringify({ list: 'wide' })
    );
    expect(readSavedListPercent('shows')).toBeNull();
  });
});

describe('MasterDetailLayout height', () => {
  // A short window: the floor stays small enough to fit it, and the list pane scrolls when large
  // text fills it with its header (MYK9-3491).
  it('floors the split at 384px and lets the list pane scroll, keeping some rows', () => {
    mockViewportWidth(1600);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 450 });
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: 200 } as DOMRect);
    renderLayout(<Detail />);
    expect(screen.getByTestId('master-detail-layout')).toHaveStyle({ height: '384px' });
    expect(screen.getByRole('region', { name: 'Test list' })).toHaveClass(
      'relative',
      'overflow-y-auto'
    );
    expect(screen.getByText('the list').parentElement).toHaveClass('min-h-48');
    rect.mockRestore();
  });

  it('fills from its own top edge to the bottom of the viewport', () => {
    mockViewportWidth(1600);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: 200 } as DOMRect);
    renderLayout(<Detail />);
    // 900 viewport - 200 top - 32 shell bottom padding (the contract's fallback)
    expect(screen.getByTestId('master-detail-layout')).toHaveStyle({ height: '668px' });
    rect.mockRestore();
  });

  it('measures the top in document coordinates, so a scrolled page gets the same height', () => {
    mockViewportWidth(1600);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 150 });
    // Scrolled 150px: the split's viewport top is 50, so its document top is still 200.
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: 50 } as DOMRect);
    renderLayout(<Detail />);
    expect(screen.getByTestId('master-detail-layout')).toHaveStyle({ height: '668px' });
    rect.mockRestore();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('keeps a caller-supplied height class and sets no inline height', () => {
    mockViewportWidth(1600);
    render(
      <MasterDetailLayout
        id="test"
        listLabel="Test list"
        detailLabel="Test detail"
        list={<p>the list</p>}
        detail={<Detail />}
        heightClassName="h-[20rem]"
      />
    );
    const el = screen.getByTestId('master-detail-layout');
    expect(el).toHaveClass('h-[20rem]');
    expect(el.style.height).toBe('');
  });
});
