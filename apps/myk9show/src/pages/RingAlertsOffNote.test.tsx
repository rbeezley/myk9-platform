import { act } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import {
  noteRingAlertsEnded,
  noteRingAlertsSignOut,
} from '@/services/notifications/ringAlertsOffNotice';
import { RingAlertsOffNote } from './RingAlertsOffNote';

describe('RingAlertsOffNote (MYK9-3817)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('appears when the sign-in ends while the page is open', () => {
    render(<RingAlertsOffNote />);
    expect(screen.queryByText(/Ring alerts/)).not.toBeInTheDocument();
    act(() => noteRingAlertsEnded());
    expect(screen.getByRole('status')).toHaveTextContent(
      'You were signed out. Ring alerts are off on this device until you sign in again.'
    );
  });

  it('stays quiet after a sign-out the person chose', () => {
    noteRingAlertsSignOut();
    render(<RingAlertsOffNote />);
    expect(screen.queryByText(/Ring alerts/)).not.toBeInTheDocument();
  });
});
