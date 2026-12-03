// Effective-entitlement contract.
//
// See openspec/changes/exhibitor-journey-completion/design.md Decision 6:
// "Use one effective-entitlement value everywhere". Modeled as a discriminated
// union on `status` so combinations like tier:'premium' + status:'expired' are
// unrepresentable at the type level.

/**
 * Account-level Premium source. 'none' when no source is currently active.
 * 'included' means the site-wide `platform_settings.premium_included` switch is
 * on (MYK9-2598): every account has Premium, with no end date and no billing.
 */
export type EntitlementSource = 'paid' | 'founding' | 'complimentary' | 'included' | 'none';

/**
 * The existing first-three-scored-shows trial, scoped to Premium Analytics
 * only (never a stand-in for full account Premium).
 */
export interface AnalyticsTrialState {
  /** 'unavailable' whenever account Premium is already active (the trial is moot). */
  status: 'active' | 'used' | 'unavailable';
  scoredShowCount: number | null;
  showLimit: number;
}

interface EffectiveEntitlementBase {
  /** Server `now()` at evaluation time (from get_own_entitlement_context()). */
  evaluatedAt: string;
  /** Upper bound until which this result may be trusted without a refresh. */
  trustedUntil: string;
  analyticsTrial: AnalyticsTrialState;
  /**
   * Active founding grant, reported INDEPENDENTLY of which source wins
   * precedence — `source` answers "what is paying for Premium right now?",
   * which is a different question from "is this person a founding member?".
   *
   * They come apart when someone holds both an active founding grant and an
   * active paid subscription: `source` is 'paid' (paid outranks grants), and
   * reading founding status off it would silently drop the founding-member
   * banner from Account and Subscription for exactly the people most likely to
   * care about it. The legacy `early_adopter_until` column was independent of
   * the paid tier, and this preserves that.
   */
  foundingGrant: { endsAt: string } | null;
}

export interface EffectiveEntitlementActive extends EffectiveEntitlementBase {
  tier: 'premium';
  status: 'active';
  source: 'paid' | 'founding' | 'complimentary';
  endsAt: string;
  /** True only for source 'paid' — grants never expose billing-management controls. */
  canManageBilling: boolean;
}

/**
 * Premium because the `premium_included` switch is on (MYK9-2598). Ranks below
 * an active paid subscription and an active grant, above expired and free.
 */
export interface EffectiveEntitlementIncluded extends EffectiveEntitlementBase {
  tier: 'premium';
  status: 'active';
  source: 'included';
  endsAt: null;
  canManageBilling: false;
}

export interface EffectiveEntitlementExpired extends EffectiveEntitlementBase {
  tier: 'free';
  status: 'expired';
  source: 'none';
  /**
   * Most relevant end date among the sources that ended, or null when no exact
   * end date is knowable. A grant cut short by revocation/supersession still
   * carries its originally SCHEDULED ends_at, and the sanitized server context
   * deliberately omits revoked_at — so the true end instant is unknown. Null
   * means "access has ended, date not knowable"; consumers must render a
   * truthful dateless phrase rather than inventing one.
   */
  endsAt: string | null;
  canManageBilling: false;
}

export interface EffectiveEntitlementFree extends EffectiveEntitlementBase {
  tier: 'free';
  status: 'free';
  source: 'none';
  endsAt: null;
  canManageBilling: false;
}

export type EffectiveEntitlement =
  | EffectiveEntitlementActive
  | EffectiveEntitlementIncluded
  | EffectiveEntitlementExpired
  | EffectiveEntitlementFree;

/** Scored-show count boundary for the Premium Analytics trial. */
export const TRIAL_SHOW_LIMIT = 3;
