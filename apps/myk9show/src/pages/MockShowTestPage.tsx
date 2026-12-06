/**
 * INTENT: temporary. The mock show test page exists for the December mock shows
 * (MYK9-2022). Delete this page, `src/features/mockShow/`, its `/account/mock-show-test`
 * route and its account-menu item once the first real show has run.
 */
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowLeft, MessageSquarePlus } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/common/PageHeader';
import { PageShell } from '@/components/common/PageShell';
import { useAuthContext } from '@/hooks/useAuthContext';
import { MockNoteBox } from '@/features/mockShow/MockNoteBox';
import { MockTaskCard } from '@/features/mockShow/MockTaskCard';
import { MockStepRow } from '@/features/mockShow/MockStepRow';
import {
  MOCK_SHOW_BEFORE_YOU_START,
  MOCK_SHOW_CLOSING_QUESTIONS,
  MOCK_SHOW_CLUB_REQUEST_NOTE_PROMPT,
  MOCK_SHOW_CLUB_REQUEST_STEPS,
  MOCK_SHOW_HOW_IT_WORKS,
  MOCK_SHOW_KEEP_OPEN,
  MOCK_SHOW_RULES,
  MOCK_SHOW_STAGES,
  MOCK_SHOW_VIDEO,
  countSteps,
} from '@/features/mockShow/mockShowSheet';
import { EMPTY_TASK_MINUTES } from '@/features/mockShow/mockShowProgress';
import { CLUB_REQUEST_TASK, findMockTestTicket } from '@/features/mockShow/mockShowTickets';
import { useMockShowTestAccess } from '@/features/mockShow/useMockShowTestAccess';
import {
  MOCK_SAVE_FAILED,
  useMockShowProgress,
  useMyMockTestTickets,
} from '@/features/mockShow/useMockShowTest';

const CLUB_REQUEST_SECTION = {
  number: CLUB_REQUEST_TASK,
  name: 'Asking for your club',
  steps: MOCK_SHOW_CLUB_REQUEST_STEPS,
};

export default function MockShowTestPage() {
  const { user } = useAuthContext();
  const access = useMockShowTestAccess();
  const { query: progressQuery, mutation, progress } = useMockShowProgress();
  const tickets = useMyMockTestTickets();
  const [freeNoteOpen, setFreeNoteOpen] = useState(false);

  if (access.isLoading) {
    return (
      <PageShell maxWidth="max-w-4xl">
        <div className="space-y-3 animate-pulse" aria-busy="true">
          <div className="h-10 rounded-md bg-muted" />
          <div className="h-40 rounded-md bg-muted" />
        </div>
      </PageShell>
    );
  }
  if (access.isError) {
    return (
      <PageShell maxWidth="max-w-4xl">
        <Alert variant="destructive" role="alert">
          <AlertDescription className="space-y-3">
            <p>Could not check your access. Check your connection and try again.</p>
            <Button type="button" variant="outline" onClick={access.retry} className="min-h-11">
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      </PageShell>
    );
  }
  if (!access.hasAccess || !user) return <Navigate to="/account" replace />;

  const myTickets = tickets.data ?? [];
  const ticketFor = (target: Parameters<typeof findMockTestTicket>[2]) =>
    findMockTestTicket(myTickets, user.id, target);

  const tickStep = (stepId: string, ticked: boolean) =>
    mutation.mutate({ kind: 'step', stepId, ticked });

  return (
    <PageShell maxWidth="max-w-4xl">
      <PageHeader
        breadcrumbs={[
          { label: 'Account', href: '/account' },
          { label: 'Mock show test', href: '/account/mock-show-test' },
        ]}
        title="Mock show test"
        showTitle
        actions={
          <Button variant="outline" asChild className="min-h-11">
            <Link to="/account">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back
            </Link>
          </Button>
        }
      />

      <p className="font-medium">{MOCK_SHOW_KEEP_OPEN}</p>
      <p className="mt-2">
        {MOCK_SHOW_VIDEO.lead}{' '}
        <a
          href={MOCK_SHOW_VIDEO.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
        >
          {MOCK_SHOW_VIDEO.label}
        </a>
      </p>
      <p className="mt-2 text-muted-foreground">
        Thank you for testing. Tick each step as you do it, write down how long each task took, and
        tell us what happened. Your notes go straight to us.
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {MOCK_SHOW_HOW_IT_WORKS.map(line => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <Alert className="mt-4">
        <AlertTitle>Three rules for the test</AlertTitle>
        <AlertDescription>
          <ol className="list-decimal space-y-1 pl-5">
            {MOCK_SHOW_RULES.map(rule => (
              <li key={rule}>{rule}</li>
            ))}
          </ol>
        </AlertDescription>
      </Alert>

      <section className="mt-6 rounded-md border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Something else on your mind?</h2>
            <p className="text-sm text-muted-foreground">
              Send us a note about anything, any time. It does not need a task.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => setFreeNoteOpen(open => !open)}
            aria-expanded={freeNoteOpen}
            className="min-h-11"
          >
            <MessageSquarePlus className="mr-2 h-4 w-4" />
            Send a note
          </Button>
        </div>
        {freeNoteOpen && (
          <div className="mt-4">
            <MockNoteBox
              id="mock-note-free"
              target={{ part: 'free' }}
              ticket={null}
              label="Your note"
              placeholder="What happened, and where were you in the app?"
            />
          </div>
        )}
      </section>

      {progressQuery.isError && (
        <Alert variant="destructive" className="mt-3">
          <AlertDescription className="space-y-3">
            <p>
              Could not load your ticks and minutes, so they are locked for now. Check your
              connection and try again.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void progressQuery.refetch()}
              className="min-h-11"
            >
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {mutation.isError && (
        <Alert variant="destructive" className="mt-3" role="alert">
          <AlertDescription>
            {MOCK_SAVE_FAILED[mutation.variables?.kind === 'minutes' ? 'minutes' : 'step']}
          </AlertDescription>
        </Alert>
      )}

      <h2 className="mt-8 text-xl font-semibold">Before you start</h2>
      <p className="text-sm text-muted-foreground">
        {progressQuery.isSuccess &&
          `${countSteps(MOCK_SHOW_BEFORE_YOU_START, progress.steps).ticked} of ${MOCK_SHOW_BEFORE_YOU_START.length} ready. `}
        Use the entries from a show you have already run.
      </p>
      <ul className="mt-2 rounded-md border border-border bg-card p-3 sm:p-4">
        {MOCK_SHOW_BEFORE_YOU_START.map(step => (
          <MockStepRow
            key={step.id}
            step={step}
            ticked={progress.steps[step.id] === true}
            onTick={tickStep}
            disabled={!progressQuery.isSuccess}
          />
        ))}
      </ul>

      <h2 className="mt-8 text-xl font-semibold">Asking for your club</h2>
      <p className="text-sm text-muted-foreground">
        You do this before this page exists for you, so tick it afterwards and tell us how it went.
      </p>
      <ol className="mt-3">
        <MockTaskCard
          task={CLUB_REQUEST_SECTION}
          ticks={progress.steps}
          minutes={EMPTY_TASK_MINUTES}
          ticket={ticketFor({ part: 'task', number: CLUB_REQUEST_TASK })}
          noteLabel={MOCK_SHOW_CLUB_REQUEST_NOTE_PROMPT}
          countsLoaded={progressQuery.isSuccess}
          disabled={!progressQuery.isSuccess}
          onTick={tickStep}
          onMinutes={() => undefined}
        />
      </ol>

      {MOCK_SHOW_STAGES.map(stage => {
        const { ticked, total } = countSteps(
          stage.tasks.flatMap(task => task.steps),
          progress.steps
        );
        return (
          <section key={stage.title} className="mt-8">
            <h2 className="text-xl font-semibold">
              {stage.title}
              {progressQuery.isSuccess && (
                <span className="ml-2 text-base font-medium text-muted-foreground">
                  {ticked} of {total}
                </span>
              )}
            </h2>
            <p className="text-sm text-muted-foreground">{stage.intro}</p>
            <ol className="mt-3 space-y-4">
              {stage.tasks.map(task => (
                <MockTaskCard
                  key={task.number}
                  task={task}
                  ticks={progress.steps}
                  minutes={progress.minutes[task.number] ?? EMPTY_TASK_MINUTES}
                  ticket={ticketFor({ part: 'task', number: task.number })}
                  countsLoaded={progressQuery.isSuccess}
                  disabled={!progressQuery.isSuccess}
                  onTick={tickStep}
                  onMinutes={(field, value) =>
                    mutation.mutate({ kind: 'minutes', number: task.number, field, value })
                  }
                />
              ))}
            </ol>
          </section>
        );
      })}

      <h2 className="mt-8 text-xl font-semibold">Three questions at the end</h2>
      <ol className="mt-3 space-y-4">
        {MOCK_SHOW_CLOSING_QUESTIONS.map((question, index) => (
          <li key={question} className="rounded-md border border-border bg-card p-4 sm:p-5">
            <MockNoteBox
              id={`mock-closing-${index + 1}`}
              target={{ part: 'closing', number: index + 1 }}
              ticket={ticketFor({ part: 'closing', number: index + 1 })}
              label={`${index + 1}. ${question}`}
            />
          </li>
        ))}
      </ol>
    </PageShell>
  );
}
