/**
 * The "classes to post" line of what is left (MYK9-2817), split from `whatIsLeft.ts`.
 *
 * A class with no release record (`phase === 'release-unknown'`) is not known to be unposted: it
 * never counts as "to post", and while one is unknown the line cannot say "every class is posted".
 */
import { isCancelledStatus } from './closeoutStatus';
import type { WhatIsLeftClass, WhatIsLeftLine } from './whatIsLeft';

/** Show Desk posts these, unless its own gates hold the class back (`postBlocked`). */
const POSTABLE_PHASES = ['needs-checking', 'ready-to-release'] as const;

const postableFirst = (cls: WhatIsLeftClass) =>
  !cls.postBlocked && POSTABLE_PHASES.some(phase => phase === cls.phase) ? 0 : 1;

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function isCancelledClass(cls: WhatIsLeftClass): boolean {
  return cls.phase === 'cancelled' || isCancelledStatus(cls.status);
}

export interface UnreleasedRead {
  /** Not cancelled, with a dog to release, known not released. */
  unreleased: WhatIsLeftClass[];
  /** Not cancelled, with no release record: posted or not is unknown. */
  releaseUnknown: WhatIsLeftClass[];
  line: WhatIsLeftLine;
}

export function readUnreleased(classes: readonly WhatIsLeftClass[]): UnreleasedRead {
  const tracked = classes.filter(
    cls => cls.releasedAt !== undefined && !isCancelledClass(cls) && cls.expectedCount !== 0
  );
  const releaseUnknown = tracked.filter(cls => cls.phase === 'release-unknown');
  const unreleased = tracked
    .filter(cls => cls.phase !== 'release-unknown' && !cls.releasedAt)
    .sort((a, b) => postableFirst(a) - postableFirst(b));
  const tracksRelease = classes.some(cls => cls.releasedAt !== undefined);
  const unknownCount = releaseUnknown.length;
  const unknownText = `${plural(unknownCount, 'class', 'classes')} whose posting could not be checked`;
  let label = `${plural(unreleased.length, 'class', 'classes')}: results not shown to exhibitors yet`;
  if (unknownCount > 0) {
    label =
      unreleased.length > 0
        ? `${label}, and ${unknownText}`
        : `${unknownText.charAt(0).toUpperCase()}${unknownText.slice(1)}`;
  }
  const open = !tracksRelease
    ? null
    : unreleased.length > 0
      ? true
      : unknownCount > 0
        ? null
        : false;
  return {
    unreleased,
    releaseUnknown,
    line: {
      key: 'unreleased',
      kind: 'unreleased',
      label,
      // Only the classes known to be unposted are counted; the unknown ones are named in the label.
      count: unreleased.length,
      classIds: [...unreleased, ...releaseUnknown].map(cls => cls.id),
      ...(unreleased.some(cls => !postableFirst(cls)) ? { postable: true as const } : {}),
      open,
      // MYK9-2810: a warning only for classes known unposted. A class with no release record has the
      // close step's own `release-unknown` concern; a caller that does not track release says nothing.
      ...(unreleased.length > 0 && tracksRelease
        ? {
            closeConcern: `${plural(unreleased.length, 'class is', 'classes are')} not posted yet.`,
          }
        : {}),
    },
  };
}
