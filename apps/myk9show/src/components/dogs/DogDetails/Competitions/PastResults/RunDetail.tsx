import React from 'react';
import { formatFaultCount } from '@/features/_shared/faultLabel';
import { formatSecondsAsMSSCC } from '@/lib/format/searchTime';

/**
 * A run's search time and faults on a result card. The result view already nulls
 * what the viewer may not see, and zero faults say nothing (as on the Overview).
 */
const RunDetail: React.FC<{ seconds: number | null; faults?: number | null }> = ({
  seconds,
  faults,
}) => {
  const time = seconds != null ? `Time ${formatSecondsAsMSSCC(seconds)}` : null;
  const parts = [time, formatFaultCount(faults)].filter(Boolean);
  if (parts.length === 0) return null;
  return <div className="myk9-record-meta mb-2 tabular-nums">{parts.join(' \u2022 ')}</div>;
};

export default RunDetail;
