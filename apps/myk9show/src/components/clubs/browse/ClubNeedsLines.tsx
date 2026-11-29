import React from 'react';
import { Link } from 'react-router-dom';
import type { ClubNeed } from './clubNeeds';

/**
 * The site admin's "what this club still needs" lines (MYK9-2514). `relative z-10` keeps a link
 * above a stretched-link card overlay; `onClick` stops the click reaching a clickable table row.
 */
export const ClubNeedsLines: React.FC<{ needs: ClubNeed[] | undefined }> = ({ needs }) => {
  if (!needs || needs.length === 0) return null;
  return (
    <ul
      className="relative z-10 flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground"
      aria-label="What this club still needs"
      data-testid="club-needs"
    >
      {needs.map(need => (
        <li key={need.kind} className="min-w-0">
          {need.href ? (
            <Link
              to={need.href}
              className="text-primary underline-offset-2 hover:underline"
              onClick={event => event.stopPropagation()}
            >
              {need.label}
            </Link>
          ) : (
            need.label
          )}
        </li>
      ))}
    </ul>
  );
};
