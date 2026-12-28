import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface RegenerateButtonProps {
  isRegenerating: boolean;
  onClick: () => void;
  variant?: 'default' | 'outline';
  label?: string;
}

export function RegenerateButton({
  isRegenerating,
  onClick,
  variant = 'default',
  label,
}: RegenerateButtonProps) {
  return (
    <Button variant={variant} className="w-full gap-2" onClick={onClick} disabled={isRegenerating}>
      {isRegenerating ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <KeyRound className="h-4 w-4" />
      )}
      {isRegenerating
        ? 'Generating new codes…'
        : (label ?? (variant === 'outline' ? 'Regenerate codes' : 'Generate new codes'))}
    </Button>
  );
}
