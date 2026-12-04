import { Command } from 'cmdk';
import { Kbd } from '@/components/ui/kbd';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { LauncherRowData } from './launcherTypes';

function ShortcutKeys({ keys }: { keys: string }) {
  return (
    <span className="ml-auto flex shrink-0 items-center gap-0.5">
      {keys.split(' ').map((key, i) => (
        <Kbd key={i} size="lg">
          {key}
        </Kbd>
      ))}
    </span>
  );
}

/**
 * One launcher row, the same everywhere (MYK9-2754): the action's own icon, a 16px label and an
 * optional 14px second line, at least 48px tall. Hover is a grey fill; the keyboard's selection adds
 * a ring. A greyed row carries its reason as the second line and nothing else, and cannot be chosen.
 * One pill per row: the registry's badge, else a registered shortcut, else nothing.
 */
export function LauncherRow({ row, inline = false }: { row: LauncherRowData; inline?: boolean }) {
  const disabled = !row.select;
  const secondLine = disabled ? row.disabledReason : row.description;
  return (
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
      ) : !disabled && row.shortcut ? (
        <ShortcutKeys keys={row.shortcut} />
      ) : null}
    </Command.Item>
  );
}
