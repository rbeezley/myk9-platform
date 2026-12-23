import { type JSX, type ReactNode } from 'react';
import { MONOGRAM_BODY_FAMILY, MONOGRAM_DISPLAY_FAMILY } from '../fonts';
import { monogramColors } from '../tokens';
import { MonogramGoldRule } from './MonogramGoldRule';

export interface MonogramSectionHeadProps {
  /** Bronze label above the title (e.g. "Trial particulars"). */
  eyebrow?: string;
  /** Section title. ReactNode so callers can interpolate data into an accent span. */
  title: ReactNode;
}

/**
 * The centered italic heading over a gold diamond rule, shared by every section of the
 * Monogram landing so the type scale lives in one place.
 */
export function MonogramSectionHead({ eyebrow, title }: MonogramSectionHeadProps): JSX.Element {
  return (
    <header className="mg-section__head" style={{ textAlign: 'center', marginBottom: 32 }}>
      {eyebrow && (
        <span
          style={{
            display: 'block',
            fontFamily: MONOGRAM_BODY_FAMILY,
            fontSize: 15,
            fontWeight: 700,
            color: monogramColors.bronze,
          }}
        >
          {eyebrow}
        </span>
      )}
      <h2
        style={{
          fontFamily: MONOGRAM_DISPLAY_FAMILY,
          fontStyle: 'italic',
          fontWeight: 500,
          fontSize: 'clamp(26px, 6vw, 34px)',
          color: monogramColors.ink,
          margin: '4px 0 0',
          lineHeight: 1.2,
        }}
      >
        {title}
      </h2>
      <MonogramGoldRule />
    </header>
  );
}
