import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/** The row's one "Change or leave this class" button (MYK9-3180), by dog and class. */
export function doorButtonName(dogName: string, className = ''): RegExp {
  return new RegExp(`^Change or leave this class: ${dogName}, ${className}`);
}

/** Opens the door and picks the option whose title starts with `title`. */
export async function chooseDoorOption(
  user: UserEvent,
  door: HTMLElement,
  title: string | RegExp
): Promise<void> {
  await user.click(door);
  await user.click(await screen.findByRole('button', { name: title }));
}
