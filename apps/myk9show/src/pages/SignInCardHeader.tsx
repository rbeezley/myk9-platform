import { Link } from 'react-router-dom';
import { RingAlertsOffNote } from './RingAlertsOffNote';

/** The logo and heading at the top of the sign-in card. */
export function SignInCardHeader({ heading, showName }: { heading: string; showName?: string }) {
  return (
    <>
      <div className="mb-1 flex justify-center">
        <Link
          to="/"
          className="flex min-h-11 items-center gap-2.5 rounded transition hover:underline focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <img
            src="/logo.svg"
            alt="myK9Show"
            width="2076"
            height="596"
            className="h-10 w-36 object-contain"
          />
        </Link>
      </div>
      <h2 className="mb-1 text-center text-base font-bold">{heading}</h2>
      {showName && <p className="mb-3 text-center text-sm text-muted-foreground">{showName}</p>}
      <RingAlertsOffNote />
    </>
  );
}
