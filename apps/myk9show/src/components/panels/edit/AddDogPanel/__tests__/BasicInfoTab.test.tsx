import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { BasicInfoTab } from '../BasicInfoTab';
import { EditPanelContext } from '@/components/panels/edit/useEditPanel';
import { UserRole } from '@/types/auth-types';
import { useUserStore } from '@/store/userStore';
import type { User } from '@/types/user-types';
import type { DogFormData } from '../types';
import { createInitialFormData } from '../types';

// ---------------------------------------------------------------------------
// Mock Supabase
// ---------------------------------------------------------------------------
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makeMockForm = (overrides: Partial<DogFormData> = {}) => {
  const data: DogFormData = { ...createInitialFormData(), ...overrides };
  return {
    data,
    errors: {},
    setValue: vi.fn(),
    setValues: vi.fn(),
    getError: vi.fn().mockReturnValue(undefined),
    getFieldProps: vi
      .fn()
      .mockReturnValue({ 'aria-invalid': false, 'aria-describedby': undefined, ref: vi.fn() }),
    touchField: vi.fn(),
    handleSubmit: vi.fn(),
    isSubmitting: false,
    isValid: true,
    reset: vi.fn(),
    hasChanges: false,
  };
};

const makeContextValue = (form: ReturnType<typeof makeMockForm>) => ({
  form,
  data: form.data as Record<string, unknown>,
  updateData: vi.fn(),
  setData: vi.fn(),
  hasChanges: false,
  isValid: true,
  errors: [],
  isLoading: false,
  setIsLoading: vi.fn(),
  runSelfNavigation: (navigate: () => void) => navigate(),
});

const renderBasicInfoTab = (
  userRole: UserRole,
  currentUserPersonId?: string,
  formOverrides: Partial<DogFormData> = {}
) => {
  const form = makeMockForm(formOverrides);
  const contextValue = makeContextValue(form);

  const result = render(
    <EditPanelContext.Provider value={contextValue}>
      <BasicInfoTab
        userRole={userRole}
        currentUserPersonId={currentUserPersonId}
        onPhotoOpen={vi.fn()}
      />
    </EditPanelContext.Provider>
  );

  return { ...result, form };
};

// ---------------------------------------------------------------------------
// Supabase mock helpers
// ---------------------------------------------------------------------------

import { supabase } from '@/services/database/supabaseClient';

const mockSupabasePeople = (
  people: { id: string; first_name: string; last_name: string; email: string | null }[]
) => {
  const chain = {
    select: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: people, error: null }),
  };
  vi.mocked(supabase.from).mockReturnValue(chain as unknown as ReturnType<typeof supabase.from>);
  return chain;
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('BasicInfoTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUserStore.setState({ people: [], users: [], isLoading: false });
  });

  describe('Exhibitor role', () => {
    // MYK9-1162: Registration is the first step now and an exhibitor cannot leave it empty, so
    // Essential never needs to send them back to add one.
    it('carries no registration prompt', () => {
      renderBasicInfoTab(UserRole.EXHIBITOR, 'person-123');
      expect(screen.queryByRole('button', { name: 'Add dog registration' })).toBeNull();
    });

    it('does NOT render the owner Select', () => {
      mockSupabasePeople([]);
      renderBasicInfoTab(UserRole.EXHIBITOR, 'person-123');

      // The owner Select has placeholder "Choose dog owner"; Gender has "Choose gender"
      // Exhibitor should never see the owner combobox
      expect(screen.queryByPlaceholderText(/Search owner/)).toBeNull();
    });

    it('does NOT fetch people from Supabase', () => {
      renderBasicInfoTab(UserRole.EXHIBITOR, 'person-123');
      expect(supabase.from).not.toHaveBeenCalled();
    });
  });

  describe('Secretary role', () => {
    it('renders the owner Select', async () => {
      mockSupabasePeople([]);
      renderBasicInfoTab(UserRole.SECRETARY);

      // After loading resolves the placeholder text appears
      expect(screen.getByPlaceholderText(/Search owner/)).toBeInTheDocument();
    });

    // MYK9-2647: the owner is searched, never loaded as a list of everyone.
    it('does not load a list of people from Supabase on mount', () => {
      renderBasicInfoTab(UserRole.SECRETARY);
      expect(supabase.from).not.toHaveBeenCalled();
    });

    it('shows the selected owner as Last, First from the people on the device', () => {
      useUserStore.setState({
        people: [
          { id: 'p1', firstName: 'Alice', lastName: 'Smith', email: 'alice@example.com' } as User,
        ],
      });
      renderBasicInfoTab(UserRole.SECRETARY, undefined, { ownerId: 'p1' });
      expect(screen.getByText('Smith, Alice')).toBeInTheDocument();
    });

    it('shows validation error when ownerId is empty after touch', async () => {
      mockSupabasePeople([{ id: 'p1', first_name: 'Alice', last_name: 'Smith', email: null }]);

      const form = makeMockForm({ ownerId: '' });
      // Simulate validation error for ownerId
      form.getError = vi.fn(field => {
        if (field === 'ownerId') return 'Please select an owner';
        return undefined;
      });
      const contextValue = makeContextValue(form);

      render(
        <EditPanelContext.Provider value={contextValue}>
          <BasicInfoTab userRole={UserRole.SECRETARY} onPhotoOpen={vi.fn()} />
        </EditPanelContext.Provider>
      );

      await waitFor(() => {
        expect(screen.getByText('Please select an owner')).toBeInTheDocument();
      });
    });
  });

  describe('Novice-friendly fields (4.E)', () => {
    it('does not mark gender/owner touched on dropdown open (no onBlur→touchField)', () => {
      // Regression guard for the "Please select a gender" flash on open. Opening
      // a Base UI Select blurs the trigger; wiring onBlur→touchField there marked
      // the still-empty field touched and surfaced its error pre-selection.
      const source = readFileSync(join(__dirname, '../BasicInfoTab.tsx'), 'utf8');
      expect(source).not.toContain("onBlur={() => form.touchField('gender')}");
      expect(source).not.toContain("onBlur={() => form.touchField('ownerId')}");
    });
  });

  describe('Accessible names (MYK9-88)', () => {
    // Base UI's Select.Trigger renders a native button; without an `id` matching
    // FormField's <Label htmlFor>, it reaches assistive technology unnamed.
    it('gives the sex combobox an accessible name from its visible label', () => {
      renderBasicInfoTab(UserRole.EXHIBITOR, 'person-123');
      expect(screen.getByRole('combobox', { name: /^Sex/ })).toBeInTheDocument();
    });

    it('gives the owner combobox an accessible name from its visible label', async () => {
      mockSupabasePeople([]);
      renderBasicInfoTab(UserRole.SECRETARY);
      await waitFor(() => {
        expect(screen.getByRole('combobox', { name: /^Owner/ })).toBeInTheDocument();
      });
    });

    it('names the photo action for a dog with no photo yet', () => {
      renderBasicInfoTab(UserRole.EXHIBITOR, 'person-123');
      expect(screen.getByRole('button', { name: 'Add dog photo' })).toBeInTheDocument();
    });

    it('names the photo action once a photo has been chosen', () => {
      renderBasicInfoTab(UserRole.EXHIBITOR, 'person-123', {
        pendingPhoto: {
          file: new File(['x'], 'dog.jpg', { type: 'image/jpeg' }),
          previewUrl: 'data:image/jpeg;base64,eA==',
        },
      });
      expect(screen.getByRole('button', { name: 'Change dog photo' })).toBeInTheDocument();
    });
  });

  describe('CLUB_ADMIN role', () => {
    it('renders the owner Select', async () => {
      mockSupabasePeople([]);
      renderBasicInfoTab(UserRole.CLUB_ADMIN);

      expect(screen.getByPlaceholderText(/Search owner/)).toBeInTheDocument();
    });
  });

  describe('SITE_ADMIN role', () => {
    it('renders the owner Select', async () => {
      mockSupabasePeople([]);
      renderBasicInfoTab(UserRole.SITE_ADMIN);

      expect(screen.getByPlaceholderText(/Search owner/)).toBeInTheDocument();
    });
  });
});
