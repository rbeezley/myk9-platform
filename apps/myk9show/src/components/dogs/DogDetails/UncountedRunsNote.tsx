import React from 'react';

/** MYK9-3363: posted qualifying runs whose trial the viewer cannot read count toward no title. */
const UncountedRunsNote: React.FC<{ count: number; className?: string }> = ({
  count,
  className = '',
}) => {
  if (!(count > 0)) return null;
  return (
    <p className={`text-sm text-muted-foreground ${className}`}>
      {count === 1 ? '1 qualifying run is' : `${count} qualifying runs are`} not counted toward
      titles, because your account can&rsquo;t open the show&rsquo;s details. This happens while a
      show is unpublished.
    </p>
  );
};

export default UncountedRunsNote;
