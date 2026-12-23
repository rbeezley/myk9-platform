import React from 'react';

interface ProgressRingProps {
  have: number;
  need: number;
  size?: 'small' | 'large';
}

/** "2/3" inside a ring that is filled by that share. */
const ProgressRing: React.FC<ProgressRingProps> = ({ have, need, size = 'large' }) => (
  <span
    className={size === 'small' ? 'dog-ring dog-ring-small' : 'dog-ring'}
    style={{ '--ring': `${need > 0 ? Math.min(1, have / need) : 0}turn` } as React.CSSProperties}
  >
    <span className="dog-ring-count">
      {have}/{need}
    </span>
  </span>
);

export default ProgressRing;
