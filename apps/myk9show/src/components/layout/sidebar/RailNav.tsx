/**
 * RailNav — the desktop sidebar as a labeled icon rail (Slack/Teams style).
 *
 * INTENT: every rail item shows its label under the icon, always. No
 * hover-only names: ringside tablets have no hover, and this audience reads
 * labels rather than exploring icons (docs/plan-sidebar-browse-pane.md).
 */

import React, { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  buildRailEntries,
  railAccessibleName,
  railLabel,
  type RailEntry,
  type RailMenuSection,
} from './railEntries';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { NavGroup, NavItem, NavRailLink } from './types';

const RAIL_ITEM_CLASS =
  'group relative flex min-h-14 w-full [@media(max-height:800px)]:min-h-12 [@media(max-height:800px)]:gap-0.5 [@media(max-height:800px)]:py-1 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2';

// Active text stays foreground: primary text on its own 10% tint measures
// 4.21:1 on the rail surface (axe, A11y smoke on #3050). The tint and the
// primary icon (non-text, 3:1) carry the active state instead.
function railItemStateClass(active: boolean): string {
  return active
    ? 'bg-primary/10 font-semibold text-foreground'
    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground';
}

function railIconClass(active: boolean): string {
  return cn('h-5 w-5', active && 'text-primary');
}

/**
 * Two lines at most, with an ellipsis (MYK9-2755): a shortened show name such as "Show-day fixture
 * ·…" broke at its hyphen and ran to three lines. The full name is the item's tooltip and accessible
 * name.
 */
// text-xs is the app's 14px caption step, the INTENT.md floor for any text.
const RAIL_LABEL_CLASS = 'line-clamp-2 max-w-full break-words text-xs font-medium leading-tight';

interface RailNavProps {
  groups: NavGroup[];
  isActive: (href: string) => boolean;
}

export function RailNav({ groups, isActive }: RailNavProps) {
  const entries = React.useMemo(() => buildRailEntries(groups), [groups]);

  return (
    <nav aria-label="Main" className="space-y-1">
      {entries.map(entry => (
        <React.Fragment key={entryKey(entry)}>
          {entry.startsGroup && (
            <div
              className="mx-2 my-3 border-t border-border [@media(max-height:800px)]:my-2"
              aria-hidden="true"
            />
          )}
          {entry.kind === 'item' && entry.item.heading && <RailHeading {...entry.item.heading} />}
          {entry.kind === 'item' ? (
            <RailLink item={entry.item} active={isActive(entry.item.href)} />
          ) : entry.kind === 'link' ? (
            <RailGroupLink link={entry.link} items={entry.items} isActive={isActive} />
          ) : (
            <RailMenu
              title={entry.menu.title}
              icon={entry.menu.icon}
              sections={entry.sections}
              isActive={isActive}
            />
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}

function entryKey(entry: RailEntry): string {
  if (entry.kind === 'item') return `item:${entry.item.title}:${entry.item.href}`;
  return entry.kind === 'link' ? `link:${entry.link.id}` : `menu:${entry.menu.id}`;
}

function RailHeading({ title, icon: Icon }: NonNullable<NavItem['heading']>) {
  return (
    <p className="flex items-center justify-center gap-1 pt-1 text-xs leading-tight text-muted-foreground">
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {title}
    </p>
  );
}

function RailLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  const link = (
    <Link
      to={item.href}
      aria-label={railAccessibleName(item)}
      aria-current={active ? 'page' : undefined}
      className={cn(
        RAIL_ITEM_CLASS,
        item.compact && 'min-h-12 gap-0 py-1',
        railItemStateClass(active)
      )}
    >
      {!item.compact && (
        <span className="relative">
          <Icon className={railIconClass(active)} aria-hidden="true" />
          {item.badge && (
            <span className="absolute -right-2.5 -top-1.5 rounded-full bg-primary px-1 text-xs font-semibold leading-4 text-primary-foreground">
              {item.badge}
            </span>
          )}
        </span>
      )}
      {/* The spaces keep the words apart in the text the accessible name must contain
          (WCAG 2.5.3); the flex column draws none. */}
      {item.caption && (
        <>
          <span className="text-xs leading-tight">{item.caption}</span>{' '}
        </>
      )}
      <span className={cn(RAIL_LABEL_CLASS, item.meta && 'font-semibold')}>{railLabel(item)}</span>
      {item.meta && (
        <>
          {' '}
          <span className="text-xs leading-tight">{item.meta}</span>
        </>
      )}
    </Link>
  );
  if (!item.tooltip) return link;
  // A shortened show name: the full one on hover and on keyboard focus.
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {item.tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

/** A rail item that opens one fixed page and is current on any page of its group (My Club). */
function RailGroupLink({
  link,
  items,
  isActive,
}: {
  link: NavRailLink;
  items: NavItem[];
  isActive: (href: string) => boolean;
}) {
  return (
    <RailLink
      item={{ title: link.title, href: link.href, icon: link.icon }}
      active={items.some(item => isActive(item.href))}
    />
  );
}

interface RailMenuProps {
  title: string;
  icon: NavItem['icon'];
  sections: RailMenuSection[];
  isActive: (href: string) => boolean;
}

function RailMenu({ title, icon: Icon, sections, isActive }: RailMenuProps) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const active = sections.some(section => section.items.some(item => isActive(item.href)));
  const showSectionTitles = sections.length > 1;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          // "true", not "page": the trigger holds the current page, it is not it.
          aria-current={active ? 'true' : undefined}
          className={cn(RAIL_ITEM_CLASS, railItemStateClass(active))}
        >
          <Icon className={railIconClass(active)} aria-hidden="true" />
          <span className={RAIL_LABEL_CLASS}>{title}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={8}
        aria-labelledby={headingId}
        className="max-h-[var(--available-height)] w-72 overflow-y-auto p-2"
      >
        <p id={headingId} className="px-2 pb-1 pt-1 text-sm font-semibold text-foreground">
          {title}
        </p>
        {sections.map(section => (
          <div key={section.title} className="pt-1">
            {showSectionTitles && (
              <p className="px-2 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {section.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {section.items.map(item => {
                const itemActive = isActive(item.href);
                return (
                  <li key={`${item.title}:${item.href}`}>
                    <Link
                      to={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={itemActive ? 'page' : undefined}
                      className={cn(
                        'flex min-h-11 flex-col justify-center rounded-md px-2 py-1.5 text-sm',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                        itemActive
                          ? 'bg-primary/10 font-semibold text-foreground'
                          : 'text-foreground hover:bg-muted/50'
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        {item.title}
                        {item.badge && (
                          <span
                            aria-label={`${item.badge} waiting`}
                            className="rounded-full bg-primary px-1.5 text-xs font-semibold leading-5 text-primary-foreground"
                          >
                            {item.badge}
                          </span>
                        )}
                      </span>
                      {item.description && (
                        <span className="text-xs text-muted-foreground">{item.description}</span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
