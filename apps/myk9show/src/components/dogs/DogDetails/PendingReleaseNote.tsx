import React from 'react';

/** MYK9-1178: one quiet line saying preliminary results will count once released. */
const PendingReleaseNote: React.FC<{ count: number }> = ({ count }) => {
  if (count <= 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {count === 1
        ? '1 result is waiting for the secretary to post it, and will count once posted.'
        : `${count} results are waiting for the secretary to post them, and will count once posted.`}
    </p>
  );
};

export default PendingReleaseNote;
