export interface ClubAddress {
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
}

export interface Club {
  id: string;
  name: string;
  email: string;
  phone: string;
  website?: string | undefined;
  description: string;
  logo: string;
  coverImage: string;
  accentColor: string;

  // Enhanced address structure
  address: ClubAddress;

  // Membership data
  memberIds?: string[] | undefined; // Array of person IDs
  // Note: Club admins are now managed through RBAC system instead of clubAdminId

  // Show data
  upcomingShows: Array<{
    id: string;
    name: string;
    date: string;
    /** Last day of a multi-day show. */
    endDate?: string;
    location: string;
    description: string;
    cancelled?: boolean;
  }>;
  pastShows: Array<{
    id: string;
    name: string;
    date: string;
    /** Last day of a multi-day show. */
    endDate?: string;
    location: string;
    description: string;
    cancelled?: boolean;
  }>;

  // MYK9-572: null = not yet authorized by a site admin (gates show
  // publication and the public club directory server-side, clubs_select /
  // enforce_show_publish_gate); undefined only while the club row itself
  // hasn't loaded yet. Set/cleared only by set_club_authorization() — the
  // client never writes this field directly.
  authorizedAt?: string | null | undefined;

  // ISO timestamp the club row was created (read-only, from replication).
  createdAt?: string | undefined;

  // Sync metadata for Local-First architecture
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

export interface ClubInput {
  name: string;
  email: string;
  phone: string;
  website?: string | undefined;
  description: string;
  logo?: string | undefined;
  coverImage?: string | undefined;
  accentColor?: string | undefined;

  // Address fields
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;

  // Additional fields
  memberIds?: string[] | undefined;
}

export interface ClubFormData {
  id: string;
  name: string;
  email: string;
  phone: string;
  website: string;
  description: string;
  logo: string;

  // Enhanced address fields
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
}

export const COUNTRIES = [
  { value: 'US', label: 'United States' },
  { value: 'CA', label: 'Canada' },
] as const;

export const DEFAULT_COUNTRY = 'US';
