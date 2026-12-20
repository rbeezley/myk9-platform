import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';

import { PublishAttentionGroups } from '../PublishAttentionGroups';
import type { PublishAttention } from '../usePublishAttention';

vi.mock('../useClubAdminEmail', () => ({ useClubAdminEmail: () => undefined }));
vi.mock('@/features/payments/useCanOpenClubPayments', async importOriginal => ({
  ...(await importOriginal<object>()),
  useCanOpenClubPayments: () => true,
}));

const show = { id: 's1', clubId: 'c1', status: 'draft' } as Show;

function publish(overrides: Partial<PublishAttention>): PublishAttention {
  return {
    show,
    isDraft: true,
    required: { state: 'ready', blockers: [] },
    registryItems: [],
    registry: 'AKC',
    registryChecking: false,
    count: 0,
    unread: false,
    ...overrides,
  };
}

const judge = {
  id: 'judges' as const,
  key: 'judges-0',
  message: 'AKC requires a judge for link-one. Assign one to its classes in Select classes.',
  href: '/shows/s1/select-classes',
};

describe('PublishAttentionGroups (MYK9-3285)', () => {
  it('draws nothing when nothing blocks and the registry needs nothing', () => {
    const { container } = render(<PublishAttentionGroups publish={publish({})} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('puts what blocks publishing first, then the registry items that never stop it', () => {
    render(
      <PublishAttentionGroups
        publish={publish({
          required: {
            state: 'ready',
            blockers: [{ key: 'premium_not_published', waitingOn: 'secretary', eta: null }],
          },
          registryItems: [judge],
        })}
      />
    );
    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
    expect(headings).toEqual(['Required to publish (1)', 'AKC requirements (1)']);
    expect(screen.getByText("These items won't prevent you from publishing.")).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /^Open premium settings: Publish the premium/ })
    ).toHaveAttribute('href', expect.stringContaining('s1'));
    expect(screen.getByText('AKC requires a judge for link-one.')).toBeInTheDocument();
    expect(screen.getByText('Assign one to its classes in Select classes.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /^Assign judge: AKC requires a judge/ })
    ).toHaveAttribute('href', '/shows/s1/select-classes');
  });

  it('leaves a step that waits on myK9Show without a button, saying who it waits on', () => {
    render(
      <PublishAttentionGroups
        publish={publish({
          required: {
            state: 'ready',
            blockers: [{ key: 'club_not_approved', waitingOn: 'myk9', eta: null }],
          },
        })}
      />
    );
    expect(screen.getByText('Your club is waiting for myK9Show approval.')).toBeInTheDocument();
    expect(screen.getByText('Waiting on myK9Show')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('says publishing is unchecked when offline, in grey, and still lists the registry items', () => {
    render(
      <PublishAttentionGroups
        publish={publish({ required: { state: 'offline', blockers: [] }, registryItems: [judge] })}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Required to publish: not checked yet' })
    ).toBeInTheDocument();
    expect(screen.getByText("Publishing hasn't been checked yet.")).toBeInTheDocument();
    expect(screen.getByText('AKC requires a judge for link-one.')).toBeInTheDocument();
  });

  it('offers Try again when the check failed', async () => {
    const retry = vi.fn();
    render(
      <PublishAttentionGroups
        publish={publish({ required: { state: 'failed', blockers: [], retry } })}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('drops the publishing words once the show is public', () => {
    render(
      <PublishAttentionGroups
        publish={publish({
          show: { ...show, status: 'published' },
          isDraft: false,
          registryItems: [judge],
        })}
      />
    );
    expect(screen.getByRole('heading', { name: 'AKC still needs (1)' })).toBeInTheDocument();
    expect(screen.queryByText(/prevent you from publishing/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Required to publish/)).not.toBeInTheDocument();
  });

  it('scrolls to the lists when a link asked for them, even when they arrive after the page', () => {
    const scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    const { rerender } = render(<PublishAttentionGroups publish={publish({})} />, {
      initialRoute: '/shows/s1/attention#publish-requirements',
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
    rerender(<PublishAttentionGroups publish={publish({ registryItems: [judge] })} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
