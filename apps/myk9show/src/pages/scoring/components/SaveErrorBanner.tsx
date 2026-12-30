import { AlertCircle } from 'lucide-react';

/** A rejected write, kept on screen until it is dismissed (MYK9-1246). */
export function SaveErrorBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss: () => void;
}) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="mx-4 mt-2 flex items-center gap-2 rounded-lg bg-destructive px-3 py-2 text-sm font-medium text-destructive-foreground"
    >
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span>{message}</span>
      <button type="button" onClick={onDismiss} className="ml-auto underline">
        Dismiss
      </button>
    </div>
  );
}
