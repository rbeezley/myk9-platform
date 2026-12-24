/**
 * The dogs of an opened upcoming show row (MYK9-3433 step 4b): one short line
 * per dog, its status word and its classes. No per-class menus: changing,
 * leaving and the class requirements live on the show's own page, which the
 * row links to.
 *
 * @module MyEntriesPage/modules/MyShowDogLines
 */

import React from 'react';
import type { MyShowDog } from './groupEntriesByShow';
import { buildDogLine, dogLineClassName, dogLineClassNotes } from './dogLineWords';
import { refundNoteText } from './refundNoteText';
import type { RefundNote } from './showMoneyState';

export interface MyShowDogLinesProps {
  dogs: readonly MyShowDog[];
  isShowCancelled: boolean;
  /** A finished show: a dog's status reads as the past show card's did ("Review incomplete"). */
  isPastShow?: boolean | undefined;
  /** dogId -> the refund recorded against that dog's order: a money fact stays on the line. */
  refunds: Readonly<Record<string, RefundNote>>;
  /** class row id -> the refund for that withdrawn or pulled class, printed against it. */
  classRefunds: Readonly<Record<string, RefundNote>>;
}

export const MyShowDogLines: React.FC<MyShowDogLinesProps> = ({
  dogs,
  isShowCancelled,
  isPastShow = false,
  refunds,
  classRefunds,
}) => (
  <ul className="divide-y divide-border" data-testid="my-show-dog-lines">
    {dogs.map(dog => {
      const line = buildDogLine(dog, isShowCancelled, isPastShow);
      const refund = refunds[dog.dogId];
      return (
        <li key={line.dogId} className="py-2" data-testid="my-show-dog-line">
          <p className="m-0 flex flex-wrap justify-between gap-x-3">
            <span className="font-semibold text-foreground [overflow-wrap:anywhere]">
              {line.dogName}
            </span>
            <span className="text-muted-foreground" data-testid="my-show-dog-line-status">
              {line.status}
            </span>
          </p>
          {/* One sentence; each class name is its own span so a reader can find it by name. */}
          <p className="m-0 [overflow-wrap:anywhere]">
            {line.classes.map((cls, index) => (
              <React.Fragment key={cls.id}>
                {index > 0 && ', '}
                <span data-testid="my-show-dog-line-class">{cls.name}</span>
                {dogLineClassNotes(cls) && ` (${dogLineClassNotes(cls)})`}
              </React.Fragment>
            ))}
          </p>
          {refund && <p className="m-0 text-sm text-muted-foreground">{refundNoteText(refund)}</p>}
          {line.classes.map(cls => {
            const note = classRefunds[cls.id];
            return (
              note && (
                <p key={cls.id} className="m-0 text-sm text-muted-foreground">
                  {dogLineClassName(cls)}: {refundNoteText(note)}
                </p>
              )
            );
          })}
        </li>
      );
    })}
  </ul>
);
