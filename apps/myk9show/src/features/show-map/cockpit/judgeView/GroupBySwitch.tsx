import { cn } from '@/lib/utils';

/**
 * How the Show Desk schedule is grouped (MYK9-3662): a view choice, like sorting a list. Radios,
 * not pressed buttons: on this schedule a pressed button is the selected class.
 */
export function GroupBySwitch({
  groupBy,
  onChange,
}: {
  groupBy: 'trial' | 'judge';
  onChange: (groupBy: 'trial' | 'judge') => void;
}) {
  return (
    <fieldset className="flex items-center gap-2 text-sm">
      <legend className="sr-only">Group the schedule by</legend>
      <span aria-hidden="true" className="text-muted-foreground">
        Group by
      </span>
      <div className="flex rounded-lg border bg-muted p-0.5">
        {(['trial', 'judge'] as const).map(value => (
          <label key={value} className="cursor-pointer">
            <input
              type="radio"
              name="cockpit-group-by"
              value={value}
              checked={groupBy === value}
              onChange={() => onChange(value)}
              className="peer sr-only"
            />
            <span
              className={cn(
                'flex min-h-11 min-w-16 items-center justify-center rounded-md px-3 font-medium peer-focus-visible:ring-2 peer-focus-visible:ring-ring',
                groupBy === value
                  ? 'bg-card text-primary shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {value === 'trial' ? 'Trial' : 'Judge'}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
