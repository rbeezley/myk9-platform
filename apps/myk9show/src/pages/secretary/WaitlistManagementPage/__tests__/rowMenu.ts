/** Choose from a waiting dog's row menu (MYK9-3712). */
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

export async function pickFromRowMenu(dog: string, item: string | RegExp) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: `More for ${dog}` }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}
