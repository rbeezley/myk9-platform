import { Button } from '@/components/ui/button';

interface Props {
  label: string;
  /** What the field holds now. */
  value: string | null;
  onUse: () => void;
  /** Hide the button on this condition instead of "the field has text" (for wording added after existing text). */
  hidden?: boolean;
  disabled?: boolean;
}

/**
 * MYK9-3127: fills an empty template field with suggested wording. It shows only while the field
 * is blank, so it can never overwrite what a club wrote and keeps no state of its own.
 */
export function SuggestedWordingButton({ label, value, onUse, hidden, disabled }: Props) {
  if (hidden ?? Boolean(value)) return null;
  return (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="h-auto p-0"
      disabled={disabled}
      onClick={onUse}
    >
      {label}
    </Button>
  );
}
