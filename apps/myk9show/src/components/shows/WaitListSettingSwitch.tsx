import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

/** One staged switch, with what its position means. It is written by Edit show's Save Changes. */
export function WaitListSettingSwitch({
  id,
  label,
  help,
  checked,
  onCheckedChange,
  disabled,
}: {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-3">
        <Switch
          id={id}
          aria-describedby={`${id}-help`}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
        {/* The label is the switch's 44px target (docs/INTENT.md § Accessibility First). */}
        <Label htmlFor={id} className="flex min-h-11 items-center">
          {label}
        </Label>
      </div>
      <p className="text-sm text-muted-foreground" id={`${id}-help`}>
        {help}
      </p>
    </div>
  );
}
