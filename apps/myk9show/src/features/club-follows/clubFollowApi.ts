import { supabase } from '@/lib/supabase';

/**
 * MYK9-3069: the app's side of "follow a club". Every call is an online-only RPC on purpose: a follow is
 * account data that is not needed offline, and the server decides who may follow (a signed-in account,
 * never a ringside passcode session) and whether the club allows it.
 */
export interface ClubFollowState {
  /** The club lets exhibitors follow it. */
  enabled: boolean;
  following: boolean;
}

export interface FollowedClub {
  clubId: string;
  clubName: string;
  followedAt: string;
}

export interface ClubFollowAdminState {
  enabled: boolean;
  followerCount: number;
}

export async function fetchClubFollowState(clubId: string): Promise<ClubFollowState> {
  const { data, error } = await supabase.rpc('get_club_follow_state', { p_club_id: clubId });
  if (error) throw error;
  const row = data?.[0];
  return { enabled: row?.enabled ?? false, following: row?.following ?? false };
}

export async function followClub(clubId: string): Promise<void> {
  const { error } = await supabase.rpc('follow_club', { p_club_id: clubId });
  if (error) throw error;
}

/**
 * MYK9-3111: record (or clear) her "Follow this club" tick for a show. The server follows the club only
 * when one of her entries for that show is actually filed, so a refused or abandoned checkout follows nothing.
 */
export async function recordClubFollowIntent(showId: string, follow: boolean): Promise<void> {
  const { error } = await supabase.rpc('record_club_follow_intent', {
    p_show_id: showId,
    p_follow: follow,
  });
  if (error) throw error;
}

export async function unfollowClub(clubId: string): Promise<void> {
  const { error } = await supabase.rpc('unfollow_club', { p_club_id: clubId });
  if (error) throw error;
}

export async function fetchMyFollowedClubs(): Promise<FollowedClub[]> {
  const { data, error } = await supabase.rpc('get_my_followed_clubs');
  if (error) throw error;
  return (data ?? []).map(row => ({
    clubId: row.club_id,
    clubName: row.club_name,
    followedAt: row.followed_at,
  }));
}

export async function fetchClubFollowAdminState(clubId: string): Promise<ClubFollowAdminState> {
  const { data, error } = await supabase.rpc('get_club_follow_admin_state', { p_club_id: clubId });
  if (error) throw error;
  const row = data?.[0];
  return { enabled: row?.enabled ?? false, followerCount: row?.follower_count ?? 0 };
}

export async function setClubFollowEnabled(clubId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_club_follow_enabled', {
    p_club_id: clubId,
    p_enabled: enabled,
  });
  if (error) throw error;
}

/** The email link's "stop these alerts": the server answers true for any token, known or not. */
export async function unfollowByToken(token: string): Promise<void> {
  const { error } = await supabase.rpc('unfollow_club_by_token', { p_token: token });
  if (error) throw error;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True only for a well-formed token, so a mangled link never reaches the server. */
export function isUnfollowToken(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID.test(value);
}
