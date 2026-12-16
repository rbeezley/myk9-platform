import { useState } from 'react';
import { Button } from '@/components/ui/button';

interface Props {
  label: string;
  /** The field already holds text, so a second click confirms the replacement. */
  hasText: boolean;
  onUse: () => void;
}

/** MYK9-3127: fills a template field with suggested wording; never overwrites text without a second click. */
export function SuggestedWordingButton({ label, hasText, onUse }: Props) {
  const [confirming, setConfirming] = useState(false);

  function handleClick() {
    if (hasText && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    onUse();
  }

  return (
    <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={handleClick}>
      {confirming ? 'Click again to replace what is written' : label}
    </Button>
  );
}
