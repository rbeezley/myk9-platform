import { screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

/** The row's one "Change or leave this class" menu item (MYK9-3180), by dog and class. */
export function doorButtonName(dogName: string, className = ''): RegExp {
  return new RegExp(`^Change or leave this class: ${dogName}, ${className}`);
}

/** The row's one "Options" menu button (MYK9-3294), by dog and class. */
export function optionsButtonName(dogName = '', className = ''): RegExp {
  return new RegExp(`^Options for ${dogName || '[^,]+'}, ${className}`);
}

/** Opens a class row's Options menu and returns the item named `item`. */
export async function findClassOption(
  user: UserEvent,
  options: HTMLElement,
  item: string | RegExp
): Promise<HTMLElement> {
  await user.click(options);
  return screen.findByRole('menuitem', { name: item });
}

/** Opens a class row's Options menu and clicks the item named `item`. */
export async function chooseClassOption(
  user: UserEvent,
  options: HTMLElement,
  item: string | RegExp
): Promise<void> {
  await user.click(await findClassOption(user, options, item));
}

/** From a row's Options menu, opens the door and picks the option whose title starts with `title`. */
export async function chooseDoorOption(
  user: UserEvent,
  options: HTMLElement,
  title: string | RegExp
): Promise<void> {
  await chooseClassOption(user, options, /^Change or leave this class/);
  await user.click(await screen.findByRole('button', { name: title }));
}

/**
 * Asserts no row (in `container`, default the whole page) offers "Change or leave this class": a row with no Options
 * menu at all passes, and a row whose menu holds other items is opened and read.
 */
export async function expectNoDoorOption(container: HTMLElement = document.body): Promise<void> {
  const user = userEvent.setup();
  for (const options of within(container).queryAllByRole('button', { name: /^Options for / })) {
    await user.click(options);
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: /^Change or leave this class/ })).toBeNull();
    await user.keyboard('{Escape}');
  }
}
