import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { EntitySectionConfig, DeletedEntity } from '../types';

// --- Mocks ---
/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock('@/components/ui/collapsible', () => ({
  Collapsible: ({ children, open, onOpenChange }: any) => (
    <div
      data-testid="collapsible"
      data-open={open}
      onClick={(e: any) => {
        if (e.target.closest('[data-testid="collapsible-trigger"]')) {
          onOpenChange?.(!open);
        }
      }}
    >
      {children}
    </div>
  ),
  CollapsibleTrigger: ({ children }: any) => (
    <div data-testid="collapsible-trigger">{children}</div>
  ),
  CollapsibleContent: ({ children }: any) => (
    <div data-testid="collapsible-content">{children}</div>
  ),
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
}));

vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children, ...props }: any) => (
    <span data-testid="badge" {...props}>
      {children}
    </span>
  ),
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: any[]) => args.filter(Boolean).join(' '),
}));

vi.mock('lucide-react', () => ({
  ChevronRight: ({ className }: any) => <span className={className}>chevron</span>,
  RefreshCw: ({ className }: any) => <span className={className}>refresh</span>,
  RotateCcw: ({ className }: any) => <span className={className}>rotate</span>,
  Trash2: ({ className }: any) => <span className={className}>trash</span>,
}));

/* eslint-enable @typescript-eslint/no-explicit-any */

const flags = vi.hoisted(() => ({ allowDelete: false }));
vi.mock('../deletedItemsFlags', () => ({
  get ALLOW_PERMANENT_DELETE() {
    return flags.allowDelete;
  },
}));

const { DeletedEntitySection } = await import('../DeletedEntitySection');

// --- Test Helpers ---

const mockItems: DeletedEntity[] = [
  {
    id: '1',
    name: 'Test Show',
    context: 'Club: ABC',
    deleted_at: new Date().toISOString(),
    deleted_by_email: 'admin@test.com',
  },
  {
    id: '2',
    name: 'Another Show',
    deleted_at: new Date(Date.now() - 86400000).toISOString(),
    deleted_by_email: null,
  },
];

function createMockConfig(overrides?: Partial<EntitySectionConfig>): EntitySectionConfig {
  return {
    type: 'show',
    label: 'Shows',
    icon: ({ className }: { className?: string }) => (
      <span data-testid="mock-icon" className={className}>
        icon
      </span>
    ),
    iconColor: 'text-purple-600',
    fetchDeleted: vi.fn().mockResolvedValue(mockItems),
    restore: vi.fn().mockResolvedValue(undefined),
    hardDelete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

// --- Tests ---

describe('DeletedEntitySection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flags.allowDelete = false;
  });

  it('does not render when count is 0', () => {
    const config = createMockConfig();
    const { container } = render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={0}
        isActionLoading={false}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    expect(container.innerHTML).toBe('');
  });

  it('renders header with label and count badge', () => {
    const config = createMockConfig();
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={3}
        isActionLoading={false}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByText('Shows')).toBeInTheDocument();
    expect(screen.getByTestId('badge')).toHaveTextContent('3');
  });

  it('calls fetchDeleted on first expand', async () => {
    const config = createMockConfig();
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    const triggerButton = screen.getByRole('button', { name: /shows/i });
    fireEvent.click(triggerButton);

    await waitFor(() => {
      expect(config.fetchDeleted).toHaveBeenCalledTimes(1);
    });
  });

  it('renders items after fetch', async () => {
    const config = createMockConfig();
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    const triggerButton = screen.getByRole('button', { name: /shows/i });
    fireEvent.click(triggerButton);

    await waitFor(() => {
      expect(screen.getByText('Test Show')).toBeInTheDocument();
      expect(screen.getByText('Another Show')).toBeInTheDocument();
    });
  });

  it('shows context when present', async () => {
    const config = createMockConfig();
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    const triggerButton = screen.getByRole('button', { name: /shows/i });
    fireEvent.click(triggerButton);

    await waitFor(() => {
      expect(screen.getByText('Club: ABC')).toBeInTheDocument();
    });
  });

  it('shows deletion metadata', async () => {
    const config = createMockConfig();
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    const triggerButton = screen.getByRole('button', { name: /shows/i });
    fireEvent.click(triggerButton);

    await waitFor(() => {
      expect(screen.getByText('admin@test.com')).toBeInTheDocument();
    });
  });

  it('calls onRestore with correct args', async () => {
    const config = createMockConfig();
    const onRestore = vi.fn();
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        onRestore={onRestore}
        onDelete={vi.fn()}
      />
    );

    const triggerButton = screen.getByRole('button', { name: /shows/i });
    fireEvent.click(triggerButton);

    await waitFor(() => {
      expect(screen.getByText('Test Show')).toBeInTheDocument();
    });

    const restoreButtons = screen.getAllByRole('button', { name: /restore/i });
    fireEvent.click(restoreButtons[0]!);

    expect(onRestore).toHaveBeenCalledWith('1', 'Test Show', 'show');
  });

  it('calls onDelete with correct args when permanent delete is switched on', async () => {
    flags.allowDelete = true;
    const config = createMockConfig();
    const onDelete = vi.fn();
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        onRestore={vi.fn()}
        onDelete={onDelete}
      />
    );

    const triggerButton = screen.getByRole('button', { name: /shows/i });
    fireEvent.click(triggerButton);

    await waitFor(() => {
      expect(screen.getByText('Test Show')).toBeInTheDocument();
    });

    const deleteButtons = screen.getAllByRole('button', { name: /delete/i });
    fireEvent.click(deleteButtons[0]!);

    expect(onDelete).toHaveBeenCalledWith('1', 'Test Show', 'show');
  });

  it('disables buttons when isActionLoading', async () => {
    flags.allowDelete = true;
    const config = createMockConfig();
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={true}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    const triggerButton = screen.getByRole('button', { name: /shows/i });
    fireEvent.click(triggerButton);

    await waitFor(() => {
      expect(screen.getByText('Test Show')).toBeInTheDocument();
    });

    const restoreButtons = screen.getAllByRole('button', { name: /restore/i });
    const deleteButtons = screen.getAllByRole('button', { name: /delete/i });

    for (const btn of restoreButtons) {
      expect(btn).toBeDisabled();
    }
    for (const btn of deleteButtons) {
      expect(btn).toBeDisabled();
    }
  });

  it('has no Delete control with the switch off, even when a handler is passed', async () => {
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={createMockConfig()}
        count={2}
        isActionLoading={false}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /shows/i }));
    await waitFor(() => expect(screen.getByText('Test Show')).toBeInTheDocument());

    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /restore/i }).length).toBeGreaterThan(0);
  });

  it('says the list could not be loaded, with Try again, not "none found"', async () => {
    const config = createMockConfig();
    (config.fetchDeleted as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(mockItems);
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        onRestore={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /shows/i }));

    expect(await screen.findByText('Could not load deleted shows.')).toBeInTheDocument();
    expect(screen.queryByText(/no deleted shows found/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Test Show')).toBeInTheDocument();
    expect(screen.queryByText('Could not load deleted shows.')).not.toBeInTheDocument();
  });

  it('shows the club and who deleted a row, and nothing about who when unrecorded', async () => {
    const config = createMockConfig();
    (config.fetchDeleted as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: 'a',
        name: 'Spring Trial',
        context: 'Rocky Mountain K9 · Oct 31, 2026',
        deleted_at: new Date().toISOString(),
        deleted_by_email: 'Pat Admin (pat@example.com)',
      },
      {
        id: 'b',
        name: 'Spring Trial',
        context: 'Front Range Scent · Nov 7, 2026',
        deleted_at: new Date().toISOString(),
        deleted_by_email: null,
      },
    ]);
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        onRestore={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /shows/i }));

    expect(await screen.findByText('Rocky Mountain K9 · Oct 31, 2026')).toBeInTheDocument();
    expect(screen.getByText('Front Range Scent · Nov 7, 2026')).toBeInTheDocument();
    expect(screen.getByText('Pat Admin (pat@example.com)')).toBeInTheDocument();
    expect(screen.queryByText(/unknown/i, { selector: 'span' })).toBeNull();
    expect(screen.getAllByText('by')).toHaveLength(1);
  });

  it('narrows rows by name, club or show text', async () => {
    const config = createMockConfig();
    (config.fetchDeleted as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'a', name: 'Spring Trial', context: 'Rocky Mountain K9', deleted_at: null },
      { id: 'b', name: 'Spring Trial', context: 'Front Range Scent', deleted_at: null },
    ]);
    render(
      <DeletedEntitySection
        lastActionType={null}
        actionVersion={0}
        config={config}
        count={2}
        isActionLoading={false}
        query="front range"
        onRestore={vi.fn()}
      />
    );

    expect(await screen.findByText('Front Range Scent')).toBeInTheDocument();
    expect(screen.queryByText('Rocky Mountain K9')).not.toBeInTheDocument();
  });
});
