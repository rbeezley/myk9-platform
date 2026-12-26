import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

export type JudgeSectionPhase = 'today' | 'upcoming' | 'past';

// Same dots as the secretary home's phase sections (MyShowsSection).
const PHASE_DOT_COLOR: Record<JudgeSectionPhase, string> = {
  today: 'bg-destructive',
  upcoming: 'bg-emerald-500',
  past: 'bg-muted-foreground',
};

interface JudgeAssignmentSectionProps {
  phase: JudgeSectionPhase;
  title: string;
  subtitle?: string;
  count: number;
  /** The list may be out of date, so an empty one is never reported as none (MYK9-3597). */
  unconfirmed?: boolean;
  defaultCollapsed?: boolean;
  /** Shown instead of the rows when the section has none. */
  empty: ReactNode;
  children: ReactNode;
}

/**
 * One phase of the judge's assignments, headed like the secretary home's show sections
 * (status dot, title, count badge, collapse). Unlike a show section it stays when empty, so
 * the judge is told why there is nothing rather than left to wonder (MYK9-2878).
 */
export function JudgeAssignmentSection({
  phase,
  title,
  subtitle,
  count,
  unconfirmed = false,
  defaultCollapsed = false,
  empty,
  children,
}: JudgeAssignmentSectionProps) {
  const [open, setOpen] = useState(!defaultCollapsed);
  return (
    <section className="mb-6 border-b border-border pb-4 last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="group mb-3 flex min-h-11 w-full items-center gap-2.5 text-left"
        aria-expanded={open}
        aria-controls={`judge-section-${phase}`}
      >
        <span
          className={`h-3 w-3 shrink-0 rounded-full ${PHASE_DOT_COLOR[phase]} ${phase === 'today' ? 'animate-pulse' : ''}`}
        />
        <span className="min-w-0 flex-1">
          <h2 className="font-sans text-base font-semibold leading-tight text-foreground">
            {title}
          </h2>
          {subtitle && (
            <span className="mt-0.5 block text-xs text-muted-foreground">{subtitle}</span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {!(unconfirmed && count === 0) && (
            <span
              data-testid={`judge-section-count-${phase}`}
              className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
            >
              {count} {count === 1 ? 'class' : 'classes'}
            </span>
          )}
          <span className="text-muted-foreground">
            {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </span>
        </span>
      </button>
      {open && (
        <div id={`judge-section-${phase}`} className="flex flex-col gap-2">
          {count > 0 ? (
            children
          ) : unconfirmed ? (
            <p className="px-1 text-xs text-muted-foreground">Nothing here in what loaded last.</p>
          ) : (
            empty
          )}
        </div>
      )}
    </section>
  );
}
