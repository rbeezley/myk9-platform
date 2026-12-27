import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { FullClassChoice } from '@/types/show-registration-types';

interface FullClassChoiceFieldProps {
  classId: string;
  /** Dog and class, for screen readers: "Rex in Interior Novice A". */
  subject: string;
  value: FullClassChoice | undefined;
  /** False when a class put on the waitlist looks to have room; undefined when that is unknown. */
  isFull: boolean | undefined;
  /** False offline, and for a class that takes no waitlist. */
  allowsWaitlist: boolean;
  /** Undefined enters the dog the ordinary way: only 'enter' may go over the limit. */
  onChange: (choice: FullClassChoice | undefined) => void;
}

/** MYK9-3666: staff only, under a class they picked that is full or that they put on the waitlist. */
export function FullClassChoiceField({
  classId,
  subject,
  value,
  isFull,
  allowsWaitlist,
  onChange,
}: FullClassChoiceFieldProps) {
  // Entering is then the only way, and it is already what happens.
  if (!allowsWaitlist && value === 'enter') return null;
  const waitlistOpen = isFull === true && allowsWaitlist;
  const options = [
    ...(waitlistOpen ? [{ option: 'waitlist', label: 'Join the waitlist' }] : []),
    isFull
      ? { option: 'enter', label: 'Enter anyway, over the limit' }
      : { option: 'enter-with-room', label: 'Enter this class' },
  ];
  return (
    <RadioGroup
      aria-label={`${isFull ? 'Class is full' : 'Waitlist request'}: ${subject}`}
      value={value ?? ''}
      onValueChange={(option: string) =>
        onChange(option === 'waitlist' || option === 'enter' ? option : undefined)
      }
      className="flex basis-full flex-wrap gap-x-6 gap-y-0"
    >
      {value === 'waitlist' && !waitlistOpen && (
        <span className="basis-full text-sm text-muted-foreground">
          The waitlist cannot be joined right now.
        </span>
      )}
      {options.map(({ option, label }) => (
        <label
          key={option}
          htmlFor={`full-${classId}-${option}`}
          className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
        >
          <RadioGroupItem id={`full-${classId}-${option}`} value={option} />
          {label}
        </label>
      ))}
    </RadioGroup>
  );
}
