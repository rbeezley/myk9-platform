import { useState } from 'react';
import { Button } from '@/components/ui/button';

interface Props {
  label: string;
  /** What the field holds now; any text there makes a second click confirm the replacement. */
  value: string | null;
  /** The template being edited, so a confirmation never carries over to another one. */
  scope: string;
  onUse: () => void;
}

/** MYK9-3127: fills a template field with suggested wording; never overwrites text without a second click. */
export function SuggestedWordingButton({ label, value, scope, onUse }: Props) {
  const [armed, setArmed] = useState<{ scope: string; value: string | null } | null>(null);
  const hasText = Boolean(value);
  // Armed only for this template and this exact text: switching or editing disarms it.
  const confirming = armed !== null && armed.scope === scope && armed.value === value;

  function handleClick() {
    if (hasText && !confirming) {
      setArmed({ scope, value });
      return;
    }
    setArmed(null);
    onUse();
  }

  return (
    <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={handleClick}>
      {confirming ? 'Click again to replace what is written' : label}
    </Button>
  );
}
