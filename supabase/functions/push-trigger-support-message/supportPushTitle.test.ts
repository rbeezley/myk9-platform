// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { supportPushTitle } from './supportPushTitle';

describe('supportPushTitle', () => {
  it('prefixes "Show day: " for a show-day priority ticket', () => {
    expect(supportPushTitle('Pat Lee', true)).toBe('Show day: Support reply from Pat Lee');
  });

  it('leaves an ordinary ticket unchanged', () => {
    expect(supportPushTitle('Pat Lee', false)).toBe('Support reply from Pat Lee');
  });
});
