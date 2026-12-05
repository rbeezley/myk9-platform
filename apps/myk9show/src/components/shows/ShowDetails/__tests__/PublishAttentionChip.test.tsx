import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { PublishAttentionChip } from '../PublishAttentionChip';
import { usePublishListFoldStore } from '@/features/show-map/cockpit/publishListFoldStore';

const control = vi.hoisted(() => ({
  value: {
    infoState: 'ready' as 'ready' | 'loading' | 'unavailable' | 'offline',
    hasPublishedPremium: false,
    landingUnpublished: false,
  },
}));

const store = vi.hoisted(() => ({
  shows: [{ id: 'show-1', publishesOwnPremium: false }] as Record<string, unknown>[],
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: (selector: (s: { shows: unknown[] }) => unknown) =>
    selector({ shows: store.shows }),
}));

vi.mock('@/features/premium/usePremiumPublishControl', () => ({
  usePremiumPublishControl: () => control.value,
}));

describe('PublishAttentionChip', () => {
  beforeEach(() => {
    control.value = { infoState: 'ready', hasPublishedPremium: false, landingUnpublished: false };
    store.shows = [{ id: 'show-1', publishesOwnPremium: false }];
    usePublishListFoldStore.setState({
      premiumNoteShowId: null,
      foldedShowId: null,
      openShowId: null,
    });
  });

  const note = (name: string) => screen.getByRole('button', { name });

  it('says while it shows the premium note, and stops saying so when it goes (MYK9-2775)', () => {
    const { unmount } = render(
      <PublishAttentionChip showId="show-1" canManageShow onOpen={vi.fn()} />
    );
    expect(usePublishListFoldStore.getState().premiumNoteShowId).toBe('show-1');
    unmount();
    expect(usePublishListFoldStore.getState().premiumNoteShowId).toBeNull();
  });

  it('does not claim the premium note while it shows the landing note', () => {
    control.value = { infoState: 'ready', hasPublishedPremium: true, landingUnpublished: true };
    render(<PublishAttentionChip showId="show-1" canManageShow onOpen={vi.fn()} />);
    expect(usePublishListFoldStore.getState().premiumNoteShowId).toBeNull();
  });

  it('on show day, while Show Desk folds the publish list, opens that list first, then the card', () => {
    usePublishListFoldStore.getState().setFolded('show-1', true);
    const onOpen = vi.fn();
    render(<PublishAttentionChip showId="show-1" canManageShow onOpen={onOpen} />);
    fireEvent.click(note('premium list not yet published'));
    expect(usePublishListFoldStore.getState().openShowId).toBe('show-1');
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(note('premium list not yet published'));
    expect(onOpen).toHaveBeenCalledWith('setup-publish-premium');
  });

  it('the landing note keeps going to the premium card even while the list is folded', () => {
    control.value = { infoState: 'ready', hasPublishedPremium: true, landingUnpublished: true };
    usePublishListFoldStore.getState().setFolded('show-1', true);
    const onOpen = vi.fn();
    render(<PublishAttentionChip showId="show-1" canManageShow onOpen={onOpen} />);
    fireEvent.click(note('landing page not yet published'));
    expect(onOpen).toHaveBeenCalledWith('setup-publish-premium');
    expect(usePublishListFoldStore.getState().openShowId).toBeNull();
  });

  it("a list folded on another show leaves this show's note going to the premium card", () => {
    usePublishListFoldStore.getState().setFolded('show-2', true);
    const onOpen = vi.fn();
    render(<PublishAttentionChip showId="show-1" canManageShow onOpen={onOpen} />);
    fireEvent.click(note('premium list not yet published'));
    expect(onOpen).toHaveBeenCalledWith('setup-publish-premium');
    expect(usePublishListFoldStore.getState().openShowId).toBeNull();
  });

  it('says the premium list is not published, and opens About on the premium card on click', () => {
    const onOpen = vi.fn();
    render(<PublishAttentionChip showId="show-1" canManageShow onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'premium list not yet published' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith('setup-publish-premium');
  });

  it('says the landing page is not published once the premium list is', () => {
    control.value = { infoState: 'ready', hasPublishedPremium: true, landingUnpublished: true };
    const onOpen = vi.fn();
    render(<PublishAttentionChip showId="show-1" canManageShow onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'landing page not yet published' }));
    expect(onOpen).toHaveBeenCalledWith('setup-publish-premium');
  });

  it('says nothing about the premium list when the club publishes its own (MYK9-1686)', () => {
    store.shows = [{ id: 'show-1', publishesOwnPremium: true }];
    const { container } = render(
      <PublishAttentionChip showId="show-1" canManageShow onOpen={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('says nothing at all when the club publishes its own premium list, whatever the landing state (MYK9-2054)', () => {
    store.shows = [{ id: 'show-1', publishesOwnPremium: true }];
    control.value = { infoState: 'ready', hasPublishedPremium: true, landingUnpublished: true };
    const { container } = render(
      <PublishAttentionChip showId="show-1" canManageShow onOpen={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing once both are published', () => {
    control.value = { infoState: 'ready', hasPublishedPremium: true, landingUnpublished: false };
    const { container } = render(
      <PublishAttentionChip showId="show-1" canManageShow onOpen={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing for someone who cannot manage the show, or while the state is unknown', () => {
    const { container, rerender } = render(
      <PublishAttentionChip showId="show-1" canManageShow={false} onOpen={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
    control.value = { infoState: 'loading', hasPublishedPremium: false, landingUnpublished: false };
    rerender(<PublishAttentionChip showId="show-1" canManageShow onOpen={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
