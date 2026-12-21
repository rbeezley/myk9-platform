import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { DashboardAttentionStrip } from '../DashboardAttentionStrip';

describe('DashboardAttentionStrip', () => {
  it('lists urgent rows before info rows', () => {
    render(
      <>
        <DashboardAttentionStrip
          upcoming={[]}
          items={[
            {
              showId: 'a',
              showName: 'A',
              kind: 'info',
              tier: 'later',
              text: 'Info row',
              href: '/a',
            },
            {
              showId: 'b',
              showName: 'B',
              kind: 'urgent',
              tier: 'soon',
              text: 'Urgent row',
              href: '/b',
            },
          ]}
        />
      </>
    );
    const rows = screen.getAllByRole('link').map(link => link.textContent);
    expect(rows[0]).toContain('Urgent row');
    expect(rows[1]).toContain('Info row');
  });
});
