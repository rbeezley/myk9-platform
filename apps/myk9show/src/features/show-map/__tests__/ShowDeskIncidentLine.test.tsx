import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { render } from '@/test/utils/testUtils';

import { buildShowAttention } from '../showAttention';
import { ShowDeskIncidentLine } from '../ShowDeskIncidentLine';

function attention(incidents: number, publishCount = 0) {
  return buildShowAttention({
    showId: 's1',
    cockpitItems: [],
    cockpitUnread: false,
    incidentReportableCount: incidents,
    tasksOpenCount: 2,
    publishCount,
  });
}

describe('ShowDeskIncidentLine (MYK9-3285)', () => {
  it('draws nothing when no incident needs follow-up, however much else is outstanding', () => {
    const { container } = render(<ShowDeskIncidentLine attention={attention(0, 3)} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps an incident that needs follow-up loud, with a link to the incident log', () => {
    render(<ShowDeskIncidentLine attention={attention(1)} />);
    expect(screen.getByText('1 incident report needs follow-up.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Incident log' })).toHaveAttribute(
      'href',
      expect.stringContaining('incident-log')
    );
  });
});
