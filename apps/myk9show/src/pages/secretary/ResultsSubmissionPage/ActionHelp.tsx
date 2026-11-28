interface ActionHelpProps {
  organization: string;
  /** The registry takes an in-app email submission (Send is offered). */
  offersSend: boolean;
  isTestClub: boolean;
}

/**
 * Plain-language contrast between the two intents on the Results Submission
 * page, branched on whether the registry accepts an in-app email submission
 * and whether this is a practice (test) club, which must never file anything.
 */
export function ActionHelp({ organization, offersSend, isTestClub }: ActionHelpProps) {
  return (
    <p className="w-full text-xs text-muted-foreground" data-testid="action-help">
      {isTestClub ? (
        <>
          This is a practice club, so do not file these results with {organization}.{' '}
          <span className="font-medium">Mark as submitted</span> only logs it here.
        </>
      ) : offersSend ? (
        <>
          <span className="font-medium">Send to {organization}</span> emails the file now. Already
          filed these results through {organization}&apos;s portal?{' '}
          <span className="font-medium">Mark as submitted</span> just logs it here.
        </>
      ) : (
        <>
          Submit through {organization}&apos;s official process, then use{' '}
          <span className="font-medium">Mark as submitted</span> to log it here.
        </>
      )}
    </p>
  );
}
