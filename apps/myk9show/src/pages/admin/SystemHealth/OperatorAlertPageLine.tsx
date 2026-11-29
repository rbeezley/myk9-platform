import { BellRing } from 'lucide-react';
import { cn } from '@/lib/utils';
import { pageStatusLine } from '@/features/admin-system-health/operatorPageSelectors';
import type { OperatorAlertPage } from '@/features/admin-system-health/operatorAlertsTypes';

const TONE_TEXT = {
  ok: 'text-success',
  warn: 'text-warning',
  fail: 'text-destructive',
} as const;

/** What an urgent alert's phone page did (MYK9-2402). Renders nothing for an ordinary alert. */
export function OperatorAlertPageLine({
  page,
  now,
}: {
  page?: OperatorAlertPage | null | undefined;
  now: number;
}) {
  if (!page) return null;
  const { text, tone } = pageStatusLine(page, now);
  return (
    <p
      data-testid="operator-alert-page"
      className={cn('mt-1 flex items-center gap-1.5 text-sm', TONE_TEXT[tone])}
    >
      <BellRing aria-hidden className="size-4 shrink-0" />
      {text}
    </p>
  );
}
