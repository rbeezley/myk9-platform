import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { RunOrderDialog } from '../RunOrderDialog';
import type { RunOrderEntry } from '@/lib/runOrderUtils';

const defaultProps = {
  open: true,
  onOpenChange: vi.fn(),
  entries: [] as RunOrderEntry[],
  onApply: vi.fn().mockResolvedValue(undefined),
};

describe('RunOrderDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    defaultProps.onApply.mockResolvedValue(undefined);
  });

  it('renders all 4 preset options', () => {
    render(<RunOrderDialog {...defaultProps} />);
    expect(screen.getByText('Armband Low to High')).toBeInTheDocument();
    expect(screen.getByText('Armband High to Low')).toBeInTheDocument();
    expect(screen.getByText('Random Shuffle')).toBeInTheDocument();
    expect(screen.getByText('Manual Drag and Drop')).toBeInTheDocument();
  });

  it('the button says how many entries it applies to, or that it reorders by hand (MYK9-2963)', async () => {
    const three = Array.from({ length: 3 }, (_, i) => ({ id: `e${i}`, armband: String(i + 1) }));
    const { user, unmount } = render(<RunOrderDialog {...defaultProps} entries={three} />);
    expect(screen.getByRole('button', { name: 'Apply to 3 entries' })).toBeInTheDocument();
    await user.click(screen.getByText('Manual Drag and Drop'));
    expect(screen.getByRole('button', { name: 'Reorder by hand' })).toBeInTheDocument();
    unmount();
    render(<RunOrderDialog {...defaultProps} entries={three.slice(0, 1)} />);
    expect(screen.getByRole('button', { name: 'Apply to 1 entry' })).toBeInTheDocument();
  });

  it('Apply button is disabled when nothing is selected', () => {
    render(<RunOrderDialog {...defaultProps} />);
    expect(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ })).toBeDisabled();
  });

  it('Apply button is enabled after selecting a preset', async () => {
    const { user } = render(<RunOrderDialog {...defaultProps} />);
    await user.click(screen.getByText('Armband Low to High'));
    expect(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ })).toBeEnabled();
  });

  it('calls onApply with armband-asc when that preset is selected', async () => {
    const { user } = render(<RunOrderDialog {...defaultProps} />);
    await user.click(screen.getByText('Armband Low to High'));
    await user.click(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ }));
    expect(defaultProps.onApply).toHaveBeenCalledWith('armband-asc', 'all');
  });

  it('calls onApply with manual when Manual Drag and Drop is selected', async () => {
    const { user } = render(<RunOrderDialog {...defaultProps} />);
    await user.click(screen.getByText('Manual Drag and Drop'));
    await user.click(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ }));
    expect(defaultProps.onApply).toHaveBeenCalledWith('manual', 'all');
  });

  it('calls onOpenChange(false) after successful apply', async () => {
    const { user } = render(<RunOrderDialog {...defaultProps} />);
    await user.click(screen.getByText('Random Shuffle'));
    await user.click(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ }));
    await waitFor(() => expect(defaultProps.onOpenChange).toHaveBeenCalledWith(false));
  });

  it('shows Applying... text and disables buttons while applying', async () => {
    let resolveApply: () => void = () => {};
    defaultProps.onApply.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          resolveApply = resolve;
        })
    );
    const { user } = render(<RunOrderDialog {...defaultProps} />);
    await user.click(screen.getByText('Armband Low to High'));
    await user.click(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Applying...' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    resolveApply();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ })).toBeEnabled()
    );
  });

  it('stays open and re-enables Apply when onApply throws', async () => {
    defaultProps.onApply.mockRejectedValue(new Error('network error'));
    const { user } = render(<RunOrderDialog {...defaultProps} />);
    await user.click(screen.getByText('Armband Low to High'));
    await user.click(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^(Apply to|Reorder by hand)/ })).toBeEnabled()
    );
    expect(defaultProps.onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('displays the entry count in the description', () => {
    const entries = Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, armband: String(i + 1) }));
    render(<RunOrderDialog {...defaultProps} entries={entries} />);
    expect(screen.getByText(/Choose how to order the 12/)).toBeInTheDocument();
  });

  it('does not render when open is false', () => {
    render(<RunOrderDialog {...defaultProps} open={false} />);
    expect(screen.queryByText('Set Run Order')).not.toBeInTheDocument();
  });
});
