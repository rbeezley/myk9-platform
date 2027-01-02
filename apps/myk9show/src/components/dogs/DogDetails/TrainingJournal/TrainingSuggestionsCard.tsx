import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useTrainingSuggestions } from './useTrainingSuggestions';
import type { SuggestionInput } from './trainingSuggestions';

interface TrainingSuggestionsCardProps {
  dogId: string;
  sessions: SuggestionInput['sessions'];
  onLogSession: (element: string) => void;
}

export function TrainingSuggestionsCard({
  dogId,
  sessions,
  onLogSession,
}: TrainingSuggestionsCardProps) {
  const suggestions = useTrainingSuggestions(dogId, sessions);
  if (suggestions.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">What to work on</CardTitle>
        <p className="text-sm text-muted-foreground">From trial results and your journal</p>
      </CardHeader>
      <CardContent className="divide-y">
        {suggestions.map(({ element, text }) => (
          <div key={element} className="py-3 first:pt-0 last:pb-0">
            <p className="font-semibold">{element}</p>
            <p className="text-sm">{text}</p>
            <Button variant="link" className="min-h-11 px-0" onClick={() => onLogSession(element)}>
              Log {/^[AEIOU]/.test(element) ? 'an' : 'a'} {element} session
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
