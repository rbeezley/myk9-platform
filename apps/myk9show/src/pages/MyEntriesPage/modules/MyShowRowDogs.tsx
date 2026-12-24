/**
 * The dogs of an opened compact show row: an upcoming show lists one line per dog
 * (`MyShowDogLines`, step 4b); a past show lists each dog's results (`PastShowResults`,
 * step 6). A past show where no class ran keeps the dog lines, and so does one with a
 * refund, because a money fact stays on the page.
 *
 * @module MyEntriesPage/modules/MyShowRowDogs
 */

import React from 'react';
import type { ResultCardModel } from '@/features/result-card';
import type { MyShowDog, MyShowGroup } from './groupEntriesByShow';
import { MyShowDogLines } from './MyShowDogLines';
import { PastShowResults } from './PastShowResults';
import { buildShowResults } from './showResults';
import type { RefundNote } from './showMoneyState';

export interface MyShowRowDogsProps {
  group: MyShowGroup;
  dogs: readonly MyShowDog[];
  isPastShow: boolean;
  refunds: Readonly<Record<string, RefundNote>>;
  classRefunds: Readonly<Record<string, RefundNote>>;
  seenResultReleaseKeys: ReadonlySet<string>;
  onResultRevealClick?: ((model: ResultCardModel) => void) | undefined;
}

export const MyShowRowDogs: React.FC<MyShowRowDogsProps> = ({
  group,
  dogs,
  isPastShow,
  refunds,
  classRefunds,
  seenResultReleaseKeys,
  onResultRevealClick,
}) => {
  const results = isPastShow
    ? buildShowResults(group, seenResultReleaseKeys, Boolean(onResultRevealClick))
    : null;
  const lines = (
    <MyShowDogLines
      dogs={dogs}
      isShowCancelled={group.isShowCancelled}
      refunds={refunds}
      classRefunds={classRefunds}
    />
  );
  if (!results) return lines;
  const hasRefund = Object.keys(refunds).length > 0 || Object.keys(classRefunds).length > 0;
  return (
    <>
      <PastShowResults results={results} onResultRevealClick={onResultRevealClick ?? noop} />
      {hasRefund && lines}
    </>
  );
};

function noop() {}
