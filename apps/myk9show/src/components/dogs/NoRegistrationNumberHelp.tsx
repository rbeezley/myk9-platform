import React from 'react';
import { Link } from 'react-router-dom';
import { registryRequiresNumberToEnter } from '@/features/registries/helpers';
import { registrationOrgCode } from './registrationForm';

interface NoRegistrationNumberHelpProps {
  /**
   * The show being entered. Known in the entry wizard, where this is one tap to
   * the existing message thread with that show's secretary. Unknown when Add
   * Dog opens from My Dogs, where the line can only say whom to ask.
   */
  showId?: string | undefined;
  /**
   * The show's registry, else the organization picked in the form: a code or a
   * full label. ASCA holds nothing for a missing number (MYK9-3696).
   */
  registry?: string | null | undefined;
  /** Keeps a half-filled form alive: the Add Dog panel opens the thread in a new tab. */
  opensInNewTab?: boolean | undefined;
  className?: string | undefined;
}

/**
 * The way out of the registration rule (MYK9-1162, MYK9-1963): an exhibitor
 * cannot add a dog with no number, but the show's secretary can enter it: held
 * until the number arrives, or outright for ASCA, which only needs a number to
 * track titles (rules 15.1.3). Says so beside the message that stopped her, and links the secretary's message thread
 * (`/messages/:showId`, the surface "Message the show secretary" already opens
 * everywhere else) rather than building a contact surface of its own.
 */
export const NoRegistrationNumberHelp: React.FC<NoRegistrationNumberHelpProps> = ({
  showId,
  registry,
  opensInNewTab = false,
  className,
}) => {
  const numberOptional =
    !!registry && !registryRequiresNumberToEnter(registrationOrgCode(registry));
  const question = numberOptional ? 'No ASCA number?' : 'Number not issued yet?';
  const secretaryCan = numberOptional
    ? ', who can enter your dog without one. ASCA only needs a number to track titles.'
    : ', who can enter your dog and hold its place until the number arrives.';

  if (!showId) {
    return (
      <p className={className}>
        {question} Ask the secretary of the show you want to enter
        {secretaryCan}
      </p>
    );
  }

  return (
    <p className={className}>
      {question}{' '}
      <Link
        to={`/messages/${showId}`}
        className="font-medium underline underline-offset-2"
        {...(opensInNewTab && { target: '_blank', rel: 'noopener noreferrer' })}
      >
        Message the show secretary
      </Link>
      {secretaryCan}
    </p>
  );
};
