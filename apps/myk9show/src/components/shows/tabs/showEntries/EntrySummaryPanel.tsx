import { CheckCircle2, Circle, Clock } from 'lucide-react';
import type { EntrySummaryModel } from './entrySummary';

/** MYK9-3365: the after-entry confirmation and "What happens next". */
export function EntrySummaryPanel({ summary }: { summary: EntrySummaryModel }) {
  const waiting = summary.steps.some(step => step.title === 'Secretary review' && !step.done);
  const Icon = waiting ? Clock : CheckCircle2;
  return (
    <section aria-label="Your entry status" className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <Icon
          className={`mt-0.5 h-5 w-5 shrink-0 ${waiting ? 'text-warning' : 'text-success'}`}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-foreground">{summary.title}</h2>
          {summary.detail && <p className="text-sm text-muted-foreground">{summary.detail}</p>}
        </div>
      </div>
      <h3 className="mt-4 text-sm font-semibold text-foreground">What happens next</h3>
      <ol className="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {summary.steps.map(step => (
          <li key={step.title} className="flex items-start gap-2 text-sm">
            {step.done ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="Done" />
            ) : (
              <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <span>
              <span className="block font-medium text-foreground">{step.title}</span>
              <span className="block text-muted-foreground">{step.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
