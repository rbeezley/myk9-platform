import { Switch } from '@/components/ui/switch';

export function ShowSwitchRow({
  id,
  label,
  description,
  checked,
  disabled,
  note,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  note?: string | undefined;
  onChange: (next: boolean) => void;
}) {
  const describedBy = `${id}-desc`;
  return (
    // The row, not the switch, is what a deep link scrolls to: Base UI puts the switch's id on a
    // hidden 1x1 input at the top-left of the page, which is nowhere near the visible control.
    <div
      id={`${id.replace('show-uses-', 'show-uses-row-')}`}
      tabIndex={-1}
      className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p id={describedBy} className="text-xs text-muted-foreground">
          {description}
          {note ? ` ${note}` : ''}
        </p>
      </div>
      {/* 44px tap row enlarges the hit area around the ~20px switch (PRODUCT.md touch floor). */}
      <label
        htmlFor={id}
        className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center"
      >
        <Switch
          id={id}
          aria-label={label}
          aria-describedby={describedBy}
          checked={checked}
          onCheckedChange={onChange}
          disabled={disabled ?? false}
        />
      </label>
    </div>
  );
}
