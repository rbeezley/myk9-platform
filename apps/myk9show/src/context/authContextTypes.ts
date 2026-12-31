import type { User } from '@supabase/supabase-js';
import type { Permission, Scope, UserRole, UserWithRoles } from '@/types/auth-types';
import type {
  PermissionWithRole,
  UserRoleWithDetails as RbacUserRoleWithDetails,
} from '@/types/rbac-types';

export interface SignOutOptions {
  /** Keep this account signed in on its other devices. */
  thisDeviceOnly?: boolean;
  /** Asked after the push cleanup: false leaves whoever signed in meanwhile alone. */
  stillWanted?: () => Promise<boolean>;
}

export type PersonIdentityState = 'unresolved' | 'resolved' | 'missing';

/** Progress of the `people` lookup behind `personIdentityState`, with a way to ask again. */
export interface PersonIdentityLookup {
  fetching: boolean;
  /** Retries exhausted and no lookup has ever succeeded for this account. */
  failed: boolean;
  retry: () => void;
}

export interface UserRoleWithDetails {
  role_id: string;
  role?: {
    name?: string;
    display_name?: string;
  };
  scope_type?: string | null;
  scope_id?: string | null;
  /** The grant's own `club_id`; set on a show-pinned grant, whose scope id is the show. */
  club_id?: string | null;
  assigned_at?: string;
  is_active: boolean;
}

export interface AuthContextType {
  user: User | null;
  userWithRoles: UserWithRoles | null;
  loading: boolean;
  signIn: (email: string, password: string, captchaToken?: string) => Promise<void>;
  signUp: (
    email: string,
    metadata?: { firstName?: string; lastName?: string },
    captchaToken?: string,
    redirectTo?: string
  ) => Promise<void>;
  resendConfirmationEmail: (
    email: string,
    captchaToken?: string,
    redirectTo?: string
  ) => Promise<void>;
  /** `returnTo`: an in-app path to load after sign-out instead of `/` (MYK9-2716). */
  signOut: (returnTo?: string, options?: SignOutOptions) => Promise<void>;
  signInWithGoogle: (redirectTo?: string) => Promise<void>;
  signInWithApple: (redirectTo?: string) => Promise<void>;
  resetPassword: (email: string, captchaToken?: string) => Promise<void>;
  /** Step-up first (MYK9-1208); `nonce` is the emailed code when GoTrue asks for one. */
  updatePassword: (newPassword: string, nonce?: string) => Promise<void>;
  updateProfile: (updates: {
    email?: string;
    password?: string;
    data?: Record<string, unknown>;
  }) => Promise<void>;
  hasRole: (role: UserRole | string) => boolean;
  hasPermission: (
    permission: Permission | string,
    scope?: Scope | { type: string; id: string }
  ) => boolean;
  getUserRoles: () => UserRole[];
  switchUserRole: (email: string) => void;
  checkPermissionAsync: (
    permission: string,
    scope?: { type: string; id: string }
  ) => Promise<boolean>;
  isAdmin: boolean;
  isSecretary: boolean;
  isExhibitor: boolean;
  isJudge: boolean;
  dbPermissions: string[];
  dbRoles: Array<{ id: string; name: string; display_name: string }>;
  rbacUserRoles: RbacUserRoleWithDetails[];
  /** Direct grant details for RBAC UI; authorization uses effective permission scopes. */
  rbacScopedPermissions: PermissionWithRole[];
  rbacLoading: boolean;
  rbacError: string | null;
  rbacLastRefreshed: string | null;
  /**
   * When set, permissions were hydrated from the device-local cache because
   * the network fetch failed on a cold boot (MYK9-200). Value is the ISO
   * timestamp the cached permissions were last fetched live.
   */
  rbacFromCacheAt: string | null;
  /** ISO time the saved staff access ended; set until a refresh succeeds (MYK9-2667). */
  rbacAccessExpiredAt: string | null;
  assignRole?: (
    userId: string,
    roleName: string,
    scope?: { type: string; id: string }
  ) => Promise<void>;
  revokeRole?: (
    userId: string,
    roleName: string,
    scope?: { type: string; id: string }
  ) => Promise<void>;
  refreshPermissions: () => Promise<void>;
  firstName: string | null;
  lastName: string | null;
  /** Whether the authoritative person lookup resolved, confirmed no row, or is unavailable. */
  personIdentityState?: PersonIdentityState;
  /** Whether that lookup is in flight or failed, and a retry. */
  personIdentityLookup?: PersonIdentityLookup;
  /** Whether a person id is available for account-scoped replicated reads. */
  hasUsablePersonId?: boolean;
  /** The cached or authoritative person id used by account-scoped reads. */
  personId?: string | null;
}
