import type { ReactNode } from 'react';
import { GazetteDoubleRule } from './GazetteDoubleRule';
import { GazetteHeading } from './GazetteHeading';

/** Section header: the double rule, then an editorial heading. */
export function GazetteSectionHead({ title }: { title: ReactNode }) {
  return (
    <header className="gz-section__head">
      <GazetteDoubleRule />
      <GazetteHeading level={2}>{title}</GazetteHeading>
    </header>
  );
}
