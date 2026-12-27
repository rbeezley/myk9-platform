import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { FullClassChoice } from '@/types/show-registration-types';

interface FullClassChoiceFieldProps {
  classId: string;
  /** Dog and class, for screen readers: "Rex in Interior Novice A". */
  subject: string;
  value: FullClassChoice | undefined;
  /** False when a class put on the waitlist looks to have room now. */
  isFull: boolean;
  /** False offline, and for a class that takes no waitlist. */
  allowsWaitlist: boolean;
  onChange: (choice: FullClassChoice) => void;
}

/** MYK9-3666: staff only, under a full class they selected. */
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
  const waitlistOpen = isFull && allowsWaitlist;
  const options: Array<{ choice: FullClassChoice; label: string }> = [
    ...(waitlistOpen ? [{ choice: 'waitlist' as const, label: 'Join the waitlist' }] : []),
    { choice: 'enter', label: isFull ? 'Enter anyway, over the limit' : 'Enter this class' },
  ];
  return (
    <RadioGroup
      aria-label={`${isFull ? 'Class is full' : 'Class has room'}: ${subject}`}
      value={value ?? ''}
      onValueChange={(choice: FullClassChoice) => onChange(choice)}
      className="flex basis-full flex-wrap gap-x-6 gap-y-0"
    >
      {value === 'waitlist' && !waitlistOpen && (
        <span className="basis-full text-sm text-muted-foreground">
          The waitlist cannot be joined right now.
        </span>
      )}
      {options.map(({ choice, label }) => (
        <label
          key={choice}
          htmlFor={`full-${classId}-${choice}`}
          className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
        >
          <RadioGroupItem id={`full-${classId}-${choice}`} value={choice} />
          {label}
        </label>
      ))}
    </RadioGroup>
  );
}
