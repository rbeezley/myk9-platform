/**
 * Scores not sent across every show on this device (MYK9-2888). It needs no show and no live
 * show, so a score the device cannot place in a show still has a list. It is the per-show list's
 * body (`ScoresNotSentList`) with every show in scope; this page owns only its way back.
 */
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScoresNotSentList } from './ScoresNotSentList';
import { ALL_SHOWS } from './useScoresNotSent';

export function JudgeScoresNotSentPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-4">
      <Button asChild variant="ghost" size="touch" className="mb-2 -ml-2">
        <Link to="/judge/dashboard">
          <ArrowLeft className="mr-2 h-4 w-4" aria-hidden />
          My assignments
        </Link>
      </Button>
      <ScoresNotSentList scope={ALL_SHOWS} />
    </main>
  );
}

export default JudgeScoresNotSentPage;
