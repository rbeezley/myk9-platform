/**
 * MYK9-3286: keyboard focus stays inside the Pull/Withdraw chooser.
 *
 * The chooser's body is keyed on the show's rulebook, so it remounts when the registry lookup
 * lands a moment after the dialog opens. In the local app that removed the focused button, focus
 * fell to <body>, and Tab walked the page underneath. This pins the repair: after the remount,
 * focus is inside the dialog again.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import { RemoveFromClassDialog } from './RemoveFromClassDialog';
import type { ShowRegistryResolution } from './useShowRegistryId';

function dialogFor(registry: ShowRegistryResolution) {
  return (
    <RemoveFromClassDialog
      open
      dogName="Willow"
      classId="class-1"
      className="Interior Novice A"
      classWhen="Sat, Jan 16"
      registry={registry}
      isSaving={false}
      onOpenChange={vi.fn()}
      onConfirm={vi.fn()}
    />
  );
}

describe('RemoveFromClassDialog: focus (MYK9-3286)', () => {
  it('keeps focus inside the dialog when the rulebook lands and the body remounts', async () => {
    const { rerender } = render(dialogFor({ status: 'resolving' }));
    const dialog = await screen.findByRole('alertdialog');
    const pull = within(dialog).getByRole('button', { name: /^pull$/i });
    pull.focus();
    expect(pull).toHaveFocus();

    rerender(dialogFor({ status: 'resolved', registry: 'AKC' }));

    // The old Pull button is gone with the old body; focus must not be left on <body>.
    expect(pull.isConnected).toBe(false);
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it('names the dog in the title and the class line', async () => {
    render(dialogFor({ status: 'resolved', registry: 'AKC' }));
    const dialog = within(await screen.findByRole('alertdialog'));

    expect(dialog.getByRole('heading', { name: 'Pull or withdraw Willow?' })).toBeVisible();
    expect(dialog.getByText(/Pick one\./)).toHaveTextContent(
      'Willow in Interior Novice A · Sat, Jan 16. Pick one.'
    );
  });
});
