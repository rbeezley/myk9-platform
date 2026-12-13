import { describe, expect, it } from 'vitest';
import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { render } from '@testing-library/react';
import { TabsContent } from '@/components/ui/tabs';
import { PrimaryTabs } from '@/components/common/PrimaryTabs';
import { useUrlTab } from '@/hooks/useUrlTab';
import type { PrimaryTabDef } from '@/components/common/PrimaryTabs';

const tabs: PrimaryTabDef[] = [
  { id: 'shows', label: 'Shows' },
  { id: 'members', label: 'Members' },
  { id: 'about', label: 'About' },
];

function ClubProfileInteractionHarness() {
  const [activeTab, setActiveTab] = useUrlTab(['shows', 'members', 'about'], 'shows');

  return (
    <>
      <PrimaryTabs tabs={tabs} value={activeTab} onValueChange={setActiveTab}>
        <TabsContent value="shows">Shows panel</TabsContent>
        <TabsContent value="members">Members panel</TabsContent>
        <TabsContent value="about">About panel</TabsContent>
      </PrimaryTabs>
      <LocationProbe />
    </>
  );
}

function LocationProbe() {
  const [searchParams] = useSearchParams();
  return <output data-testid="search-params">{searchParams.toString()}</output>;
}

describe('club profile interactions', () => {
  it('activates profile tabs through the real pointer path', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ClubProfileInteractionHarness />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('tab', { name: 'About' }));

    expect(screen.getByRole('tab', { name: 'About' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('About panel')).toBeVisible();
    expect(screen.getByTestId('search-params')).toHaveTextContent('tab=about');
  });

  // MYK9-3003: old links keep working. Unknown ids (upcoming, branding) fall to Shows.
  it.each(['upcoming', 'branding', 'nonsense'])(
    'falls back to Shows for an old ?tab=%s link',
    tab => {
      render(
        <MemoryRouter initialEntries={[`/clubs/c1?tab=${tab}`]}>
          <ClubProfileInteractionHarness />
        </MemoryRouter>
      );

      expect(screen.getByRole('tab', { name: 'Shows' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText('Shows panel')).toBeVisible();
    }
  );
});
