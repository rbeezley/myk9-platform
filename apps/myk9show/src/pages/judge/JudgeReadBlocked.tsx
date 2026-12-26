import { AlertCircle } from 'lucide-react';
import { JudgeRetryButton } from './JudgeRetryButton';

interface JudgeReadBlockedProps {
  title: string;
  body: string;
  /** A retry is in flight. */
  retrying: boolean;
  /** Left out when pressing could do nothing (no connection). */
  retry?: (() => void) | undefined;
}

/** Says why assignments can't truthfully be shown (judge home, ringside home). */
export function JudgeReadBlocked({ title, body, retrying, retry }: JudgeReadBlockedProps) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center py-16 text-center">
      <AlertCircle className="mb-4 h-12 w-12 text-warning" />
      <h2 className="mb-2 text-lg font-semibold text-foreground">{title}</h2>
      <p className="mb-6 max-w-sm text-muted-foreground">{body}</p>
      {retry && <JudgeRetryButton retrying={retrying} onRetry={() => retry()} />}
    </div>
  );
}
