import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { HealthTimeline, type HealthEvent } from './HealthTimeline';
import { downloadFile, exportToCSV } from '@/lib/export';
import { toast } from 'sonner';

vi.mock('@/lib/export', () => ({
  downloadFile: vi.fn(),
  exportToCSV: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
      <div {...props}>{children}</div>
    ),
  },
}));

const exportToCSVMock = vi.mocked(exportToCSV);
const downloadFileMock = vi.mocked(downloadFile);
const toastErrorMock = vi.mocked(toast.error);

describe('HealthTimeline card affordances', () => {
  const event: HealthEvent = {
    id: 'vaccination-1',
    recordId: 'vaccination-1',
    recordType: 'vaccination',
    type: 'vaccination',
    title: 'Rabies Vaccination',
    date: new Date('2026-02-14T12:00:00Z'),
    status: 'completed',
  };

  it.each(['timeline', 'grid'])('keeps %s cards static without a click action', mode => {
    const onDeleteEvent = vi.fn();
    render(<HealthTimeline dogId="dog-123" events={[event]} onDeleteEvent={onDeleteEvent} />);
    if (mode === 'grid') {
      fireEvent.click(screen.getByRole('button', { name: 'Grid view' }));
    }

    const card = screen.getByText(event.title).closest('.shadow-card');
    expect(card).not.toHaveClass('cursor-pointer');
    expect(card).not.toHaveClass('hover:shadow-md');
    fireEvent.click(screen.getByText(event.title));
    expect(onDeleteEvent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: `Delete ${event.title}` }));
    expect(onDeleteEvent).toHaveBeenCalledWith(event);
  });

  it('names the view toggle and counts one event in the singular', () => {
    render(<HealthTimeline dogId="dog-123" events={[event]} />);
    expect(screen.getByText('1 event')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Grid view' }));
    expect(screen.getByRole('button', { name: 'Timeline view' })).toBeInTheDocument();
  });

  it.each(['timeline', 'grid'])('preserves real %s card actions', mode => {
    const onEventClick = vi.fn();
    const onDeleteEvent = vi.fn();
    render(
      <HealthTimeline
        dogId="dog-123"
        events={[event]}
        onEventClick={onEventClick}
        onDeleteEvent={onDeleteEvent}
      />
    );
    if (mode === 'grid') {
      fireEvent.click(screen.getByRole('button', { name: 'Grid view' }));
    }

    expect(screen.getByText(event.title).closest('.shadow-card')).toHaveClass(
      'cursor-pointer',
      'hover:shadow-md'
    );
    fireEvent.click(screen.getByText(event.title));
    expect(onEventClick).toHaveBeenCalledExactlyOnceWith(event);
    fireEvent.click(screen.getByRole('button', { name: `Delete ${event.title}` }));
    expect(onDeleteEvent).toHaveBeenCalledExactlyOnceWith(event);
    expect(onEventClick).toHaveBeenCalledTimes(1);
  });
});

describe('HealthTimeline export', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-09T12:00:00Z'));
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('exports health events as a calm CSV timeline', () => {
    const events: HealthEvent[] = [
      {
        id: 'event-1',
        type: 'vaccination',
        title: 'Rabies Vaccination',
        description: 'Three-year rabies vaccine',
        date: new Date('2026-02-14T12:00:00Z'),
        vetName: 'Miller',
        clinic: 'Oak Street Vet',
        cost: 42.5,
        status: 'completed',
        notes: 'Certificate on file',
        expiration: new Date('2029-02-14T12:00:00Z'),
        attachments: [
          {
            id: 'attachment-1',
            name: 'rabies-certificate.pdf',
            type: 'document',
            url: '/rabies-certificate.pdf',
            uploadedAt: new Date('2026-02-14T12:30:00Z'),
          },
        ],
      },
    ];

    render(<HealthTimeline dogId="dog-123" events={events} />);

    fireEvent.click(screen.getByRole('button', { name: /export timeline/i }));

    expect(exportToCSVMock).toHaveBeenCalledWith(
      [
        {
          Date: new Date('2026-02-14T12:00:00Z'),
          Type: 'Vaccination',
          Title: 'Rabies Vaccination',
          Status: 'Completed',
          Description: 'Three-year rabies vaccine',
          Veterinarian: 'Miller',
          Clinic: 'Oak Street Vet',
          Cost: 42.5,
          'Expiration Date': new Date('2029-02-14T12:00:00Z'),
          Notes: 'Certificate on file',
          Attachments: 'rabies-certificate.pdf',
        },
      ],
      'dog-123-health-timeline-2026-05-09',
      { dateFormat: 'YYYY-MM-DD' }
    );
  });

  it('exports an empty timeline with headers', () => {
    render(<HealthTimeline dogId="dog-empty" events={[]} />);

    fireEvent.click(screen.getByRole('button', { name: /export timeline/i }));

    expect(downloadFileMock).toHaveBeenCalledWith(
      '"Date","Type","Title","Status","Description","Veterinarian","Clinic","Cost","Expiration Date","Notes","Attachments"',
      'dog-empty-health-timeline-2026-05-09.csv',
      'text/csv'
    );
    expect(exportToCSVMock).not.toHaveBeenCalled();
  });

  it('does not offer adding a record in read-only mode', () => {
    render(<HealthTimeline dogId="dog-empty" events={[]} readOnly />);

    expect(screen.queryByRole('button', { name: /add health record/i })).not.toBeInTheDocument();
  });

  it('allows deleting a mapped record from the timeline', () => {
    const onDeleteEvent = vi.fn();
    const event: HealthEvent = {
      id: 'vacc-vaccination-1',
      recordId: 'vaccination-1',
      recordType: 'vaccination',
      type: 'vaccination',
      title: 'Rabies Vaccination',
      date: new Date('2026-02-14T12:00:00Z'),
      status: 'completed',
    };

    render(<HealthTimeline dogId="dog-123" events={[event]} onDeleteEvent={onDeleteEvent} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Rabies Vaccination' }));

    expect(onDeleteEvent).toHaveBeenCalledWith(event);
  });

  it('imports valid pasted CSV records', () => {
    const onImportRecords = vi.fn().mockResolvedValue({ succeeded: 1, failed: 0, errors: [] });

    render(<HealthTimeline dogId="dog-123" events={[]} onImportRecords={onImportRecords} />);

    fireEvent.click(screen.getByRole('button', { name: /import records/i }));
    fireEvent.change(screen.getByPlaceholderText(/type,title,date/i), {
      target: {
        value: 'Type,Title,Date,Description\nVaccination,Rabies,2026-02-14,Three-year vaccine',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /^preview$/i }));

    expect(screen.getByText(/1 ready to import/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^import$/i }));

    expect(onImportRecords).toHaveBeenCalledWith([
      {
        type: 'vaccination',
        data: expect.objectContaining({
          dog_id: 'dog-123',
          vaccine_name: 'Rabies',
          date_given: '2026-02-14',
        }),
      },
    ]);
  });

  it('blocks import and shows feedback when pasted CSV has errors', () => {
    const onImportRecords = vi.fn();

    render(<HealthTimeline dogId="dog-123" events={[]} onImportRecords={onImportRecords} />);

    fireEvent.click(screen.getByRole('button', { name: /import records/i }));
    fireEvent.change(screen.getByPlaceholderText(/type,title,date/i), {
      target: {
        value: 'Type,Title,Date\nVaccination,Rabies,02/14/2026',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /^preview$/i }));

    expect(screen.getByText(/1 errors must be fixed first/i)).toBeInTheDocument();
    expect(screen.getByText(/date must use yyyy-mm-dd/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^import$/i }));

    expect(onImportRecords).not.toHaveBeenCalled();
    expect(toastErrorMock).toHaveBeenCalledWith('Fix CSV errors before importing.');
  });
});

describe('HealthTimeline filters via the shared list toolkit', () => {
  const events: HealthEvent[] = [
    {
      id: 'vacc-1',
      type: 'vaccination',
      title: 'Rabies Vaccination',
      date: new Date('2026-02-14T12:00:00Z'),
      status: 'completed',
    },
    {
      id: 'visit-1',
      type: 'vet_visit',
      title: 'Annual Checkup',
      date: new Date('2025-06-01T12:00:00Z'),
      status: 'completed',
    },
  ];

  it('narrows the timeline with the search box', () => {
    render(<HealthTimeline dogId="dog-123" events={events} />);

    fireEvent.change(screen.getByLabelText(/search health records/i), {
      target: { value: 'checkup' },
    });

    expect(screen.getByText('Annual Checkup')).toBeInTheDocument();
    expect(screen.queryByText('Rabies Vaccination')).not.toBeInTheDocument();
  });

  it('states type and search in a sentence and "Show all health records" clears both', async () => {
    const user = userEvent.setup();
    render(<HealthTimeline dogId="dog-123" events={events} />);

    await user.click(screen.getByRole('combobox', { name: 'Type' }));
    await user.click(await screen.findByRole('option', { name: 'Vet Visit' }));
    fireEvent.change(screen.getByLabelText(/search health records/i), {
      target: { value: 'checkup' },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 of 2 health records.');

    await user.click(screen.getByRole('button', { name: 'Show all health records' }));
    expect(screen.getByText('Rabies Vaccination')).toBeInTheDocument();
    expect(screen.getByLabelText(/search health records/i)).toHaveValue('');
  });

  it('narrows the timeline by type with the always-visible Type select', async () => {
    const user = userEvent.setup();
    render(<HealthTimeline dogId="dog-123" events={events} />);

    await user.click(screen.getByRole('combobox', { name: 'Type' }));
    await user.click(await screen.findByRole('option', { name: 'Vet Visit' }));

    expect(screen.getByText('Annual Checkup')).toBeInTheDocument();
    expect(screen.queryByText('Rabies Vaccination')).not.toBeInTheDocument();
  });

  it('has no Year filter: the timeline already groups by year', () => {
    render(<HealthTimeline dogId="dog-123" events={events} />);

    expect(screen.queryByRole('combobox', { name: 'Year' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /2025/ })).toBeInTheDocument();
  });

  it('omits Type in vaccinations-only mode', () => {
    render(<HealthTimeline dogId="dog-123" events={events} vaccinationsOnly />);

    expect(screen.queryByRole('combobox', { name: 'Type' })).not.toBeInTheDocument();
  });
});

describe('HealthTimeline unknown event type', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Simulates the health-event type enum gaining a value ahead of the frontend.
  // Both eventTypeConfig[event.type] lookups (render + CSV export) were unguarded
  // and would throw on the .icon / .label access, blanking the timeline.
  const unknownEvent: HealthEvent = {
    id: 'event-x',
    type: 'genetic_test' as HealthEvent['type'],
    title: 'DNA panel',
    date: new Date('2026-02-14T12:00:00Z'),
    status: 'completed',
  };

  it('renders an event with an unknown type instead of crashing', () => {
    // A throwing render fails this test, so finding the title proves it degraded.
    render(<HealthTimeline dogId="dog-123" events={[unknownEvent]} />);
    expect(screen.getByText('DNA panel')).toBeInTheDocument();
  });

  it('exports an unknown event type with a fallback label', () => {
    render(<HealthTimeline dogId="dog-123" events={[unknownEvent]} />);

    fireEvent.click(screen.getByRole('button', { name: /export timeline/i }));

    expect(exportToCSVMock).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ Title: 'DNA panel', Type: 'Other' })]),
      expect.any(String),
      { dateFormat: 'YYYY-MM-DD' }
    );
  });
});
