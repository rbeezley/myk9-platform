/**
 * The links at the top of an opened upcoming show row (MYK9-3433 step 4): the
 * show's Actions menu, its own page, and the way there.
 *
 * @module MyEntriesPage/modules/MyShowRowLinks
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { MyShowAddressLine } from './MyShowAddressLine';

const LINK =
  'inline-flex min-h-[44px] items-center rounded text-sm text-primary hover:underline ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2';

export interface MyShowRowLinksProps {
  actionsMenu: React.ReactNode;
  showName: string;
  /** The show page's path, or `null` when the exhibitor cannot open it. */
  showPageHref: string | null;
  street: string;
  directionsUrl: string | null;
  mapAddress: string;
}

export const MyShowRowLinks: React.FC<MyShowRowLinksProps> = ({
  actionsMenu,
  showName,
  showPageHref,
  street,
  directionsUrl,
  mapAddress,
}) => (
  <div className="myk9-entries-show-actions">
    {actionsMenu}
    {showPageHref && (
      <Link to={showPageHref} aria-label={`Show page for ${showName}`} className={LINK}>
        Show page
      </Link>
    )}
    {street ? (
      <MyShowAddressLine street={street} />
    ) : (
      directionsUrl && (
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Get directions to ${mapAddress}`}
          className={LINK}
        >
          Directions
        </a>
      )
    )}
  </div>
);
