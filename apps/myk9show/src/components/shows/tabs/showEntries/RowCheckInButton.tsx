/**
 * The check in a class row carries itself, in both views (MYK9-3463). One button, so the two views
 * cannot name it differently. The name says which run: a dog can be in the same class twice.
 *
 * @module components/shows/tabs/showEntries/RowCheckInButton
 */

import { CLASS_ROW_TEXT } from '@/pages/MyEntriesPage/modules/classRowStatusText';
import { LINK_CLASS } from '@/pages/MyEntriesPage/modules/MyShowClassRowTools';

export function RowCheckInButton({
  dogName,
  className,
  classWhen,
  onClick,
}: {
  dogName: string;
  className: string;
  classWhen: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Check in ${dogName} for ${className}${classWhen ? `, ${classWhen}` : ''}`}
      className={`${LINK_CLASS} relative z-10`}
    >
      {CLASS_ROW_TEXT.checkIn}
    </button>
  );
}
