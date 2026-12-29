/**
 * The "Class entries" heading above the My Shows list, for screen readers only: on screen it sat
 * empty above "Upcoming shows", which Version D does not draw (MYK9-3724).
 *
 * A real heading, not a styled <p>: this and "My Dogs" were the page's two
 * section labels and neither was reachable by heading navigation, so a
 * screen-reader user had exactly one landmark (the h1) for the whole surface.
 *
 * It is also the always-mounted focus FALLBACK after leaving a class
 * (MYK9-658): when a filter removes the dog card the exhibitor just left a
 * class from, the card's own anchor is gone and focus would drop to `<body>`.
 * Programmatically focusable only (`tabIndex={-1}`); `dogCardAnchor.ts` owns
 * the id so the dialog and this heading cannot disagree about it.
 *
 * @module MyEntriesPage/modules/MyShowsListHeading
 */

import React from 'react';
import { MY_SHOWS_LIST_HEADING_ID } from './dogCardAnchor';
import { ALL_ENTRIES_LABEL } from './myShowsCopy';

export const MyShowsListHeading: React.FC = () => (
  <h2
    id={MY_SHOWS_LIST_HEADING_ID}
    tabIndex={-1}
    // Hidden from sight, and the next block keeps no gap for it (`space-y` would add one).
    className="sr-only [&+*]:!mt-0"
  >
    {ALL_ENTRIES_LABEL}
  </h2>
);
