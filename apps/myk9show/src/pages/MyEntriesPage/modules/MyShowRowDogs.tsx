/**
 * The dogs of an opened compact show row: an upcoming show lists one line per dog
 * (`MyShowDogLines`, step 4b); a past show lists each dog's results (`PastShowResults`,
 * step 6), with the classes that were not scored and any refund beside them. A cancelled or
 * unreadable past show keeps the dog lines.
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
      isPastShow={isPastShow}
      refunds={refunds}
      classRefunds={classRefunds}
    />
  );
  if (!results) return lines;
  return (
    <PastShowResults
      results={results}
      onResultRevealClick={onResultRevealClick ?? noop}
      refunds={refunds}
      classRefunds={classRefunds}
    />
  );
};

function noop() {}
