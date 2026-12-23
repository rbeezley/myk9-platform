import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { IncidentNoticeCard } from './IncidentNoticeCard';

describe('IncidentNoticeCard', () => {
  it('links the publish workflow and the public status page', () => {
    render(<IncidentNoticeCard />);
    expect(screen.getByRole('link', { name: 'Post or clear the notice' })).toHaveAttribute(
      'href',
      'https://github.com/rbeezley/myk9-platform/actions/workflows/publish-status.yml'
    );
    expect(screen.getByRole('link', { name: 'Open the public status page' })).toHaveAttribute(
      'href',
      'https://rbeezley.github.io/myk9-platform/'
    );
  });
});
