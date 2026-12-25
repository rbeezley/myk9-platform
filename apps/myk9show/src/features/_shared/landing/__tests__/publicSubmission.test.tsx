import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { FinalCtaBand } from '@/features/heritage/landing/sections/FinalCtaBand';
import { PublicSubmissionContext, paperEntryMethods } from '../publicSubmission';

describe('paperEntryMethods (MYK9-3496)', () => {
  const secretary = { email: 'sec@example.org', mailingAddress: 'PO Box 1' };

  it('takes mail only with checks and a mailing address, and email with an address', () => {
    expect(paperEntryMethods({ acceptCheckPayments: true }, secretary)).toEqual({
      mail: true,
      email: true,
    });
    expect(paperEntryMethods({}, secretary)).toEqual({ mail: false, email: true });
    expect(
      paperEntryMethods({ acceptCheckPayments: true }, { email: null, mailingAddress: ' ' })
    ).toEqual({ mail: false, email: false });
    expect(paperEntryMethods({ acceptCheckPayments: true }, undefined)).toEqual({
      mail: false,
      email: false,
    });
  });
});

describe('Heritage entry method cards (MYK9-3496)', () => {
  it('names online alone until the page says the club takes paper entries', () => {
    render(<FinalCtaBand canEnterOnline />);
    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(screen.queryByText('By Post')).not.toBeInTheDocument();
    expect(screen.queryByText('By Email')).not.toBeInTheDocument();
  });

  it('adds the accepted methods', () => {
    render(
      <PublicSubmissionContext.Provider value={{ mail: true, email: false, blank: null }}>
        <FinalCtaBand canEnterOnline />
      </PublicSubmissionContext.Provider>
    );
    expect(screen.getByText('By Post')).toBeInTheDocument();
    expect(screen.queryByText('By Email')).not.toBeInTheDocument();
  });
});
