import { useState } from 'react';
import { screen, within } from '@testing-library/react';
import { HeaderActions } from '@/components/layout/HeaderActions';
import { CommandPalette } from '@/components/common/CommandPalette';

/**
 * The header's launcher trigger and the launcher, wired the way AppHeader wires them (MYK9-2764),
 * for tests that render a page beside the real Actions door without the whole header.
 */
export function ActionsLauncher() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <HeaderActions onOpen={() => setOpen(true)} open={open} shortcutHint="Ctrl K" />
      <CommandPalette open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Click the Actions button and return the open launcher. */
export async function openActionsLauncher(user: {
  click: (element: Element) => Promise<void>;
}): Promise<HTMLElement> {
  await user.click(await screen.findByTestId('header-actions-trigger'));
  return screen.findByTestId('launcher');
}

/** The labels of the launcher's rows (or one group's), in order, without second lines or pills. */
export function launcherRowLabels(container: HTMLElement): string[] {
  return within(container)
    .getAllByRole('option')
    .map(
      option => option.querySelector('[data-slot="launcher-row-label"]')?.textContent?.trim() ?? ''
    );
}
