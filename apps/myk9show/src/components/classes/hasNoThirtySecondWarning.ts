import type { ClassRequirements } from '@/hooks/queries/useClassRequirements';

/** True when the class's rule says the timer gives no 30-second warning. */
export function hasNoThirtySecondWarning(req: ClassRequirements): boolean {
  return req.thirty_second_warning === false;
}
