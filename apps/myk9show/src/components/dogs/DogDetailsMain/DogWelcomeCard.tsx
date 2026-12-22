/**
 * The welcome for a dog with no entries at all (MYK9-3362). ActivityTab renders it
 * only after a verified empty read, so an offline or failed read never reads as "new".
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronRight, Circle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRailRegistrationsQuery } from '@/hooks/queries/useRegistrationsDatabase';
import type { Dog } from '@/types/dog-types';

/** What this viewer may do; an absent action leaves its row as plain text. */
export interface DogWelcomeActions {
  onEditDetails?: (() => void) | undefined;
  onAddPhoto?: (() => void) | undefined;
  onAddRegistration?: (() => void) | undefined;
  findShowHref?: string | undefined;
}

interface Step {
  title: string;
  hint: string;
  done: boolean;
  onSelect?: (() => void) | undefined;
  to?: string | undefined;
}

const ROW = 'flex min-h-14 w-full items-center gap-3 py-2 text-left';

function StepRow({ title, hint, done, onSelect, to }: Step) {
  const actionable = !done && (onSelect || to);
  const body = (
    <>
      {done ? (
        <Check className="h-6 w-6 flex-shrink-0 text-success" aria-hidden="true" />
      ) : (
        <Circle className="h-6 w-6 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
      {done && <span className="text-sm text-muted-foreground">Done</span>}
      {actionable && <ChevronRight className="h-5 w-5 flex-shrink-0 text-primary" aria-hidden />}
    </>
  );

  return (
    <li className="border-t border-border">
      {!actionable ? (
        <div className={ROW}>{body}</div>
      ) : to ? (
        <Link to={to} className={`${ROW} hover:bg-accent`}>
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onSelect} className={`${ROW} hover:bg-accent`}>
          {body}
        </button>
      )}
    </li>
  );
}

const DogWelcomeCard: React.FC<{ dog: Dog; dogName: string; actions: DogWelcomeActions }> = ({
  dog,
  dogName,
  actions,
}) => {
  const { data: registrationRead, isError } = useRailRegistrationsQuery(dog.id);
  // Unknown (loading, failed, offline) is not "none": the row is left out then.
  const registrations =
    isError || registrationRead?.offline ? undefined : registrationRead?.registrations;

  const steps: Step[] = [
    {
      title: 'Add basic information',
      hint: 'Breed and birth date',
      done: Boolean(dog.breed && dog.dateOfBirth),
      onSelect: actions.onEditDetails,
    },
    {
      title: 'Add a photo',
      hint: `So ${dogName} is easy to spot`,
      done: Boolean(dog.imageUrl),
      onSelect: actions.onAddPhoto,
    },
    ...(registrations
      ? [
          {
            title: 'Add a registration',
            hint: 'Needed for licensed shows',
            done: registrations.length > 0,
            onSelect: actions.onAddRegistration,
          },
        ]
      : []),
    {
      title: 'Find your first show',
      hint: 'Pick a date and classes',
      done: false,
      to: actions.findShowHref,
    },
  ];

  return (
    <section className="myk9-section-card">
      <h2 className="text-xl font-semibold">Welcome, {dogName}!</h2>
      <p className="mb-3 text-muted-foreground">Let&apos;s get ready for your first show.</p>
      <ul>
        {steps.map(step => (
          <StepRow key={step.title} {...step} />
        ))}
      </ul>
      {actions.findShowHref && (
        <Button asChild className="mt-3 min-h-11 w-full">
          <Link to={actions.findShowHref}>Browse upcoming shows</Link>
        </Button>
      )}
    </section>
  );
};

export default DogWelcomeCard;
