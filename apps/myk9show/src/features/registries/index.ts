/**
 * Registry config — public API.
 *
 * Usage:
 *   import { getRegistry, getSport } from '@/features/registries';
 *   const akc = getRegistry('AKC');
 *   const scentWork = getSport(akc, 'scent-work');
 */

export { listRegistries, getRegistry, getSport, getRegistrySportName } from './lookup';

export type {
  Registry,
  RegistryId,
  RegistrySport,
  RegistryDogFields,
  RegistryRegistrationField,
  LevelSpec,
  ElementSpec,
  ClassVariant,
  ClassVariantKind,
} from './types';
export { akcRegistry, AKC_EXHIBITOR_AGREEMENT, AKC_PREMIUM_SCOUTING_STATEMENT } from './akc';
export { ukcRegistry, UKC_EXHIBITOR_AGREEMENT } from './ukc';
export { ascaRegistry, ASCA_EXHIBITOR_AGREEMENT, ASCA_PREMIUM_REQUIRED_STATEMENT } from './asca';
export {
  getShowStyle,
  getExhibitorShowStyle,
  getTrialRegistry,
  getTrialTimezone,
  resolveBrowserTrialTimezone,
  deriveRegistryId,
  getPremiumScoutingStatement,
  getPremiumRequiredStatement,
  getPremiumSportRules,
  resolveConfiguredRegistryId,
  registryRequiresNumberToEnter,
} from './helpers';
export type { ShowStyle } from './helpers';

// MYK9-1945: what each registry owes at the end of a show.
export {
  getCloseoutDuties,
  describeResultsDeadline,
  lastTrialDay,
  resultsDeadlineCoversTrialType,
  resultsDeadlineFor,
} from './closeoutDuties';
export type { RegistryCloseoutDuty, RegistryCloseoutDutyKind } from './closeoutDuties';

// MYK9-632: Withdraw vs Pull. Rulebook facts, per registry.
export {
  PULL_REFUND_NOTE,
  WITHDRAWAL_REASON_CODES,
  WITHDRAW_REFUND_NOTE,
  getWithdrawalPolicy,
  getWithdrawalReason,
  isWithdrawalReasonCode,
  withdrawalReasonLabel,
} from './withdrawalPolicy';
export type {
  RegistryWithdrawalPolicy,
  RemoveFromClassKind,
  WithdrawalReasonCode,
  WithdrawalReasonSpec,
} from './withdrawalPolicy';

// MYK9-1078: judge setup cheat sheet data (UKC Nosework, AKC Scent Work).
export {
  getClassSetupValue,
  getSearchAreaSize,
  getSetupSheet,
  getSetupValue,
  akcSetupSheet,
  ukcSetupSheet,
} from './setupRules';
export type {
  SetupElementGroup,
  SetupExcerpt,
  SetupLevelColumn,
  SetupNote,
  SetupPage,
  SetupRow,
  SetupSheet,
} from './setupRules';
