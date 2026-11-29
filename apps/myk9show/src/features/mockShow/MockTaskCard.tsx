import { MockMinutesField } from './MockMinutesField';
import { MockNoteBox } from './MockNoteBox';
import { MockStepRow } from './MockStepRow';
import { CLUB_REQUEST_TASK } from './mockShowTickets';
import { MOCK_SHOW_NOTE_PROMPTS, countSteps, type MockShowTask } from './mockShowSheet';
import type { MinutesField, MockTaskMinutes } from './mockShowProgress';
import type { SupportTicket } from '../support/supportTickets';

interface MockTaskCardProps {
  /** Tasks 1 to 12, or the "Asking for your club" section as task 0. */
  task: MockShowTask;
  ticks: Readonly<Record<string, boolean>>;
  minutes: MockTaskMinutes;
  ticket: SupportTicket | null;
  onTick: (stepId: string, ticked: boolean) => void;
  onMinutes: (field: MinutesField, value: number | null) => void;
  /** Shown above the note box for "Asking for your club" in place of the generic label. */
  noteLabel?: string;
  /** False until the saved ticks have loaded: no count is shown, so no false "0 of 9". */
  countsLoaded?: boolean;
  /** True until the saved ticks and minutes have loaded, so nothing can overwrite them. */
  disabled?: boolean;
}

export function MockTaskCard({
  task,
  ticks,
  minutes,
  ticket,
  onTick,
  onMinutes,
  noteLabel,
  countsLoaded = true,
  disabled = false,
}: MockTaskCardProps) {
  const isClubRequest = task.number === CLUB_REQUEST_TASK;
  const { ticked, total } = countSteps(task.steps, ticks);

  return (
    <li className="rounded-md border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        {/* The page already heads the "Asking for your club" section. */}
        {isClubRequest ? (
          <span />
        ) : (
          <h3 className="text-base font-semibold sm:text-lg">{`Task ${task.number}. ${task.name}`}</h3>
        )}
        {countsLoaded && (
          <p
            className="text-sm font-medium text-muted-foreground"
            aria-label={`${isClubRequest ? 'Asking for your club' : `Task ${task.number}`}: ${ticked} of ${total} steps ticked`}
          >
            {ticked} of {total}
          </p>
        )}
      </div>

      <ul className="mt-2 space-y-1">
        {task.steps.map(step => (
          <MockStepRow
            key={step.id}
            step={step}
            ticked={ticks[step.id] === true}
            onTick={onTick}
            disabled={disabled}
          />
        ))}
      </ul>

      <div className="mt-4 space-y-4">
        {!isClubRequest && (
          <>
            <MockMinutesField
              id={`mock-minutes-${task.number}`}
              label="Minutes it took"
              value={minutes.minutes}
              onCommit={value => onMinutes('minutes', value)}
              disabled={disabled}
            />
            <MockMinutesField
              id={`mock-access-minutes-${task.number}`}
              label="Minutes in your Access program (roughly)"
              value={minutes.accessMinutes}
              onCommit={value => onMinutes('accessMinutes', value)}
              disabled={disabled}
            />
          </>
        )}
        <MockNoteBox
          id={`mock-note-${task.number}`}
          target={{ part: 'task', number: task.number }}
          ticket={ticket}
          label={noteLabel ?? 'Your notes on this task'}
          placeholder="Where you got stuck, what you didn't understand, what looked wrong."
        />
        {!isClubRequest && (
          <details className="text-sm text-muted-foreground">
            <summary className="min-h-11 cursor-pointer py-2">What to write down</summary>
            <ul className="list-disc space-y-1 pl-5">
              {MOCK_SHOW_NOTE_PROMPTS.map(prompt => (
                <li key={prompt}>{prompt}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}
