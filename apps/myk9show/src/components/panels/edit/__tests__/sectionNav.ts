import { screen, within } from '@testing-library/react';

const nav = () => screen.getByRole('navigation', { name: 'Sections' });

/** The entry in a sectioned panel's list that jumps to a section. */
export const sectionButton = (name: string | RegExp) => within(nav()).getByRole('button', { name });

/** The names in the list, in order. */
export const sectionNames = () =>
  within(nav())
    .getAllByRole('button')
    .map(button => (button.textContent ?? '').trim());

/** The name of the section marked current, or '' when the list is not on the page. */
export const currentSectionName = () =>
  screen.queryByRole('navigation', { name: 'Sections' })?.querySelector('[aria-current="true"]')
    ?.textContent ?? '';
