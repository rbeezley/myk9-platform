import { useId, type ComponentPropsWithoutRef, type ReactNode, type Ref } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { panelSectionDomId } from './usePanelSections';

export interface PanelSectionItem<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
}

interface PanelSectionLayoutProps<T extends string> {
  items: readonly PanelSectionItem<T>[];
  current: T;
  onJump: (section: T) => void;
  containerRef: Ref<HTMLDivElement>;
  children: ReactNode;
}

/**
 * MYK9-3657: an edit panel as one scrolling page, with every section named in a list that jumps
 * to it: a list down the left from md up, a "Jump to section" picker on a phone. Both stay in view.
 */
export function PanelSectionLayout<T extends string>({
  items,
  current,
  onJump,
  containerRef,
  children,
}: PanelSectionLayoutProps<T>) {
  const pickerId = useId();
  return (
    <div ref={containerRef} className="md:flex md:items-start md:gap-4">
      {/* The phone's own picker: a native select, so it opens as the device's list. */}
      <div className="sticky top-0 z-10 -mx-2 bg-card px-2 py-2 md:hidden">
        <label htmlFor={pickerId} className="mb-1 block text-xs font-medium text-muted-foreground">
          Jump to section
        </label>
        <select
          id={pickerId}
          value={current}
          onChange={event => onJump(event.target.value as T)}
          className="min-h-[44px] w-full rounded-md border border-input bg-card px-3 text-base font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {items.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <nav
        aria-label="Sections"
        className="hidden rounded-xl border border-border/30 bg-gradient-to-r from-muted/50 to-muted/30 p-1 md:sticky md:top-4 md:flex md:w-48 md:shrink-0 md:flex-col md:gap-1"
      >
        {items.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={id === current ? 'true' : undefined}
            onClick={() => onJump(id)}
            className={cn(
              'flex min-h-[44px] items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              id === current
                ? 'bg-background text-primary shadow-sm'
                : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>
      <div className="mt-4 min-w-0 flex-1 space-y-8 md:mt-0">{children}</div>
    </div>
  );
}

/** One section of a sectioned panel. `aria-label` names it for a screen reader after a jump. */
export function PanelSection({
  section,
  className,
  ...props
}: ComponentPropsWithoutRef<'section'> & { section: string }) {
  return (
    <section
      id={panelSectionDomId(section)}
      tabIndex={-1}
      // The margin keeps a jumped-to section clear of the phone's picker.
      className={cn('scroll-mt-24 space-y-6 focus:outline-none md:scroll-mt-4', className)}
      {...props}
    />
  );
}
