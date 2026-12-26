import { JudgeRetryButton } from './JudgeRetryButton';

interface JudgeStatsReadNoticeProps {
  message: string;
  /** A retry is in flight. The button stays focusable and ignores presses. */
  retrying: boolean;
  /** Left out when pressing could do nothing (no connection). */
  onRetry?: (() => void) | undefined;
}

/** Says that a judge page's figures or classes are missing or old (MYK9-3523, MYK9-3597). */
export function JudgeStatsReadNotice({ message, retrying, onRetry }: JudgeStatsReadNoticeProps) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4"
    >
      <p>{message}</p>
      {onRetry && <JudgeRetryButton retrying={retrying} onRetry={onRetry} />}
    </div>
  );
}

export function JudgeStatsUnavailable() {
  return <p className="text-center py-8 text-muted-foreground">Couldn't load this.</p>;
}
