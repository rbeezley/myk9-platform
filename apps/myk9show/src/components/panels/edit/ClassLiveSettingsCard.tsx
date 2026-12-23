import type { ReactNode } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * Show Desk's class settings inside Edit class (MYK9-2379): status, expected start, ring, judge, time limit,
 * scoring and stewards. Like every other field in the dialog they are a
 * draft until Save Changes (MYK9-2805); Save writes them through the paths each control used when
 * it saved on its own, so the form's older copy never writes status or judge
 * (`withoutLiveSettings`). The panel's own Status field gives way to these. Its ring, time limit and Judge
 * sit inside the card; its Judge gives way while the live picker is shown.
 */
export function ClassLiveSettingsCard({ children }: { children: ReactNode }) {
  return (
    <Card data-testid="class-live-settings">
      <CardHeader>
        <CardTitle>Show day</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
