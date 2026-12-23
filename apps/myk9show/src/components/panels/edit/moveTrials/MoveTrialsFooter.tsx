import React from 'react';
import { Button } from '@/components/ui/button';
import type { MoveTrials } from './useMoveTrials';
import { moveButtonLabel } from './moveTrialsText';

interface MoveTrialsFooterProps {
  move: MoveTrials;
  /** Closes Edit Show once the move is done. */
  onDone: () => void;
  /** Re-opens Edit Show on the Premium tab with the moved dates. */
  onPublishPremium: () => void;
}

/** Replaces the panel's Cancel / Save while trials are being moved, so there is one way to save. */
export const MoveTrialsFooter: React.FC<MoveTrialsFooterProps> = ({
  move,
  onDone,
  onPublishPremium,
}) => (
  <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
    {move.moved ? (
      <>
        <Button type="button" variant="outline" className="min-h-11" onClick={onDone}>
          Done
        </Button>
        {move.moved.premium_published && (
          <Button type="button" className="min-h-11" onClick={onPublishPremium}>
            Publish the premium again
          </Button>
        )}
      </>
    ) : (
      <>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={move.close}
          disabled={move.isMoving}
        >
          Cancel move
        </Button>
        <Button type="button" className="min-h-11" onClick={move.move} disabled={!move.canMove}>
          {move.isMoving ? 'Moving...' : moveButtonLabel(move.preview)}
        </Button>
      </>
    )}
  </div>
);
