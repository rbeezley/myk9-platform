import type { MouseEvent } from 'react';
import { Command } from 'cmdk';
import { Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { LauncherRowData } from './launcherTypes';

/**
 * One launcher row, the same everywhere (MYK9-2754): the action's own icon, a 16px label and an
 * optional 14px second line, at least 48px tall. Hover is a grey fill; the keyboard's selection adds
 * a ring. A greyed row carries its reason as the second line and nothing else, and cannot be chosen.
 * One pill per row at most: the registry's badge. Chord shortcuts are not drawn here (MYK9-3119):
 * they do not work while the search field has focus; `? All shortcuts` lists them.
 */
export function LauncherRow({ row, inline = false }: { row: LauncherRowData; inline?: boolean }) {
  const disabled = !row.select;
  const secondLine = disabled ? row.disabledReason : row.description;
  const item = (
    <Command.Item
      value={row.id}
      disabled={disabled}
      onSelect={() => row.select?.()}
      data-testid={row.testId}
      className={cn(
        'flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm text-foreground outline-none',
        'hover:bg-muted data-[selected=true]:ring-2 data-[selected=true]:ring-ring',
        'data-[disabled=true]:cursor-default data-[disabled=true]:hover:bg-transparent',
        inline && 'sm:w-auto sm:pr-3',
        row.destructive && !disabled && 'text-destructive'
      )}
    >
      <span
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground',
          disabled && 'opacity-60'
        )}
      >
        {row.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          data-slot="launcher-row-label"
          className={cn('block', disabled && 'text-muted-foreground')}
        >
          {row.label}
        </span>
        {row.starred && <span className="sr-only">, in My Tools</span>}
        {secondLine && <span className="block text-xs text-muted-foreground">{secondLine}</span>}
      </span>
      {!disabled && row.badge ? (
        <Badge
          variant={row.badgeTone === 'routine' ? 'secondary' : 'destructive'}
          className="ml-auto shrink-0"
          data-testid={row.testId ? `${row.testId}-badge` : undefined}
        >
          {row.badge}
        </Badge>
      ) : null}
    </Command.Item>
  );
  if (!row.toggleFavorite) return item;
  return (
    <div className="flex items-center" data-testid={row.testId ? `${row.testId}-wrap` : undefined}>
      <div className="min-w-0 flex-1">{item}</div>
      <FavoriteStar row={row} toggle={row.toggleFavorite} />
    </div>
  );
}

/** Keeps focus in the search field: the star is for the pointer, the button by search for keys. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * The star beside a show tool (MYK9-3255), the same as Reports favorites: outline adds, filled
 * removes, a 44px target. It sits beside the option, never inside it, and is hidden from assistive
 * technology, so the list stays one option per tool; the keyboard and screen reader route is the
 * button beside the search field and Alt+S, which act on the highlighted tool.
 */
function FavoriteStar({ row, toggle }: { row: LauncherRowData; toggle: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      title={row.starred ? `Remove from My Tools` : `Add to My Tools`}
      data-testid={row.testId ? `${row.testId}-star` : undefined}
      data-starred={row.starred ? 'true' : 'false'}
      onMouseDown={keepFocus}
      onClick={event => {
        event.stopPropagation();
        toggle();
      }}
      className={cn(
        'flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-muted',
        row.starred ? 'text-primary' : 'text-muted-foreground'
      )}
    >
      <Star className={cn('h-5 w-5', row.starred && 'fill-current')} aria-hidden="true" />
    </button>
  );
}
