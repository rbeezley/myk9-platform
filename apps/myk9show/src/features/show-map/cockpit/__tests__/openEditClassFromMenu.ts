import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/**
 * Edit class lives in the class's ··· menu only (owner, MYK9-2968): the header's own button was a
 * duplicate of the menu's first item and was removed.
 */
export async function openEditClassFromMenu(user: UserEvent, className: string): Promise<void> {
  await user.click(screen.getByRole('button', { name: `Actions for ${className}` }));
  await user.click(await screen.findByRole('menuitem', { name: 'Edit class' }));
}
