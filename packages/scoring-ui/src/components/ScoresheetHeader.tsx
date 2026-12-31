/**
 * ScoresheetHeader -- the one header every scoresheet shares (MYK9-1501).
 *
 * The dog is the header: Up control, armband, then the call name with the breed
 * and then the handler under it, unlabelled (owner, MYK9-3806). Only that part is pinned. The class context (trial,
 * element, level, judge) sits beneath it and scrolls with the sheet, wrapping
 * rather than truncating (MYK9-1697), so the pinned part stays well under 15%
 * of a phone screen and the timer, time, result and Save fit one screen.
 *
 * The dog's call name never breaks mid-word (MYK9-2383): its minimum width is its longest word,
 * so when the Up control, the offline icon and the armband leave it too little room, the name
 * drops to a row of its own instead of being squeezed onto three lines ("Wil/lo/w").
 *
 * The armband badge grows with its digits (4-digit armbands are common at larger
 * trials) instead of squeezing them into a fixed square (MYK9-1086).
 */

import React, { type ReactNode } from 'react';
import { OfflineScoresIndicator } from './OfflineScoresIndicator';

export interface ScoresheetHeaderProps {
  /** The Up control from `useScoresheetLeave`. */
  upButton: ReactNode;
  armband: number | string;
  /** 'A' or 'B' classes: shown under the number, as on the ringside entry list. */
  section?: string | undefined;
  dogName: string;
  breed?: string | undefined;
  handlerName: string;
  /** How the dog alerts, where the rulebook has the handler declare it. */
  alert?: string | undefined;
  /** Context lines (trial date, trial label, or the sport name), shown in one row. */
  titleLines: string[];
  /** Class line: element, level and judge. */
  subtitle?: string | undefined;
  headerActions?: ReactNode;
}

export const ScoresheetHeader: React.FC<ScoresheetHeaderProps> = ({
  upButton,
  armband,
  section,
  dogName,
  breed,
  handlerName,
  alert,
  titleLines,
  subtitle,
  headerActions,
}) => (
  <>
    {/* Pinned: Up, the dog and the host actions. Name, handler and breed wrap
        rather than truncate (MYK9-1697). */}
    <header className="sticky top-[var(--scoresheet-header-top,var(--pwa-banner-height,0px))] z-10 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-border bg-card/90 px-3 py-2 backdrop-blur-sm">
      {upButton}
      <OfflineScoresIndicator />
      <div
        className="flex h-14 min-w-[3.5rem] flex-shrink-0 items-center justify-center rounded-xl bg-primary px-2.5 shadow-sm"
        data-testid="scoresheet-armband"
      >
        <span className="flex flex-col items-center font-bold leading-none text-primary-foreground">
          <span className="text-xl leading-none tabular-nums">{armband}</span>
          {section === 'A' || section === 'B' ? (
            <>
              <span className="sr-only">, Section </span>
              <span className="mt-1 text-[13px] leading-none" data-testid="scoresheet-section">
                {section}
              </span>
            </>
          ) : null}
        </span>
      </div>
      <div className="min-w-min flex-1 basis-28 break-words leading-tight">
        <div className="text-lg font-semibold leading-tight" data-testid="scoresheet-dog-name">
          {dogName}
        </div>
        {breed ? <p className="m-0 text-sm leading-tight text-muted-foreground">{breed}</p> : null}
        <p className="m-0 text-sm leading-tight text-muted-foreground">{handlerName}</p>
        {alert ? (
          <p className="m-0 text-sm font-medium leading-tight" data-testid="scoresheet-alert">
            Alert: {alert}
          </p>
        ) : null}
      </div>
      {headerActions}
    </header>
    {/* Class context under the pinned part, scrolling with the sheet. Inline
        text, so it wraps between words; each separator is glued to the word
        before it, so no line starts with a dot. */}
    <div className="px-3 pt-2 text-center text-sm leading-tight text-muted-foreground">
      <h1 className="m-0 inline font-sans text-sm font-medium leading-tight">
        {titleLines.map((line, index) => (
          <span key={line}>
            {index > 0 && <span aria-hidden>{' · '}</span>}
            {line}
          </span>
        ))}
      </h1>
      {subtitle ? (
        <span>
          <span aria-hidden>{' · '}</span>
          {subtitle}
        </span>
      ) : null}
    </div>
  </>
);
