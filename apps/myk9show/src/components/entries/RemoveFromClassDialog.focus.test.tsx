/**
 * MYK9-3286: keyboard focus stays inside the Pull/Withdraw chooser.
 *
 * The chooser's body used to be keyed on the show's rulebook, so it remounted when the registry
 * lookup landed a moment after the dialog opened. In the local app that removed the focused
 * button, focus fell to <body>, and Tab walked the page underneath. Step changes did the same.
 * These pin the repair: no remount when the rules land, and focus stays inside across steps.
 */
import { describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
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
  it('keeps the focused button (no remount) when the rulebook lands', async () => {
    const { rerender } = render(dialogFor({ status: 'resolving' }));
    const dialog = await screen.findByRole('alertdialog');
    const pull = within(dialog).getByRole('button', { name: /^pull$/i });
    pull.focus();
    expect(pull).toHaveFocus();

    rerender(dialogFor({ status: 'resolved', registry: 'AKC' }));

    // The body used to be keyed on the rulebook, so this replaced Pull and dropped focus to
    // <body>. Now the same button survives, still focused, and Withdraw opens up beside it.
    expect(pull.isConnected).toBe(true);
    expect(pull).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: /^withdraw$/i })).toBeEnabled();
  });

  it('discards a reason picked under one rulebook when the answer changes', async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialogFor({ status: 'resolved', registry: 'AKC' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await user.click(dialog.getByRole('button', { name: /^withdraw$/i }));
    await user.click(dialog.getByRole('button', { name: /dog in season/i }));
    expect(dialog.getByRole('button', { name: /withdraw entry/i })).toBeInTheDocument();

    rerender(dialogFor({ status: 'unavailable' }));

    // No rulebook, no reason list: back on the chooser with Withdraw closed, never a confirm
    // carrying a reason from a registry no longer known.
    expect(dialog.queryByRole('button', { name: /withdraw entry/i })).not.toBeInTheDocument();
    expect(dialog.getByRole('heading', { name: 'Pull or withdraw Willow?' })).toBeVisible();
    expect(dialog.getByRole('button', { name: /^withdraw$/i })).toBeDisabled();
  });

  it('keeps focus inside the dialog when a step change removes the pressed button', async () => {
    const user = userEvent.setup();
    render(dialogFor({ status: 'resolved', registry: 'AKC' }));
    const dialog = await screen.findByRole('alertdialog');
    const inside = () => dialog.contains(document.activeElement);

    // choose -> confirm (Pull), confirm -> choose (Back), choose -> reason (Withdraw),
    // reason -> confirm (a reason): each press unmounts the button that held focus.
    await user.click(within(dialog).getByRole('button', { name: /^pull$/i }));
    await waitFor(() => expect(inside()).toBe(true));
    await user.click(within(dialog).getByRole('button', { name: /^back$/i }));
    await waitFor(() => expect(inside()).toBe(true));
    await user.click(within(dialog).getByRole('button', { name: /^withdraw$/i }));
    await waitFor(() => expect(inside()).toBe(true));
    await user.click(within(dialog).getByRole('button', { name: /dog in season/i }));
    await waitFor(() => expect(inside()).toBe(true));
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
