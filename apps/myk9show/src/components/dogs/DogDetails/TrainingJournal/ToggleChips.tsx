import { Button } from '@/components/ui/button';

interface ToggleChipsProps {
  choices: readonly string[];
  selected: readonly string[];
  onToggle: (choice: string) => void;
}

/** Form choices as pressable chips. */
export function ToggleChips({ choices, selected, onToggle }: ToggleChipsProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {choices.map(choice => (
        <Button
          key={choice}
          type="button"
          variant={selected.includes(choice) ? 'default' : 'outline'}
          aria-pressed={selected.includes(choice)}
          onClick={() => onToggle(choice)}
          className="min-h-11 rounded-full"
        >
          {choice}
        </Button>
      ))}
    </div>
  );
}
