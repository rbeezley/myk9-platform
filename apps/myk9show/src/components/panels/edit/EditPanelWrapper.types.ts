import type React from 'react';
import type { z } from 'zod';
import type { EditPanelDeleteOption } from './EditPanelDelete';
import type { FieldLocation } from './usePanelValidationNavigation';
import type { PanelLeaveControl } from './usePanelLeaveControl';

/**
 * `inline` renders the form body and footer with no container of its own, for a
 * host that is already a slide-out and swaps this form into its body as a mode
 * (MYK9-1089). The host owns the header, Back and Escape, and routes each of
 * them through `closeRequestRef` so the discard prompt still guards a dirty form.
 */
export type EditPanelVariant = 'panel' | 'inline';

export interface EditPanelSaveContext {
  /**
   * Wrap any navigation the save itself performs (e.g. routing to the record
   * just created) so the unsaved-changes route guard stands down for exactly
   * that call. Suppressing for the whole save instead would leave the form
   * unguarded for the duration of a slow request — during which the user can
   * still navigate, and the save can still fail (MYK9-165).
   */
  runSelfNavigation: (navigate: () => void) => void;
}

/**
 * Tab walk for a tabbed panel (MYK9-931, owner decision 13). The panel owns the
 * active tab (via `usePanelValidationNavigation`) and hands it here so the footer
 * can walk it: in `create` mode every tab but the last shows "Next: <tab>" in
 * place of Save, blocked while the current tab misses a required field; the last
 * shows the save button ("Add <Object>"). `edit` mode shows Save on every tab.
 */
export interface EditPanelSteps {
  mode: 'create' | 'edit';
  tabs: ReadonlyArray<{ value: string; label: string }>;
  activeTab: string;
  onTabChange: (tab: string) => void;
  /** The same field -> tab/element map the panel gives `usePanelValidationNavigation`. */
  locate: (field: string) => FieldLocation<string> | undefined;
  /** Runs once the current tab's required fields pass; return false to stay on the tab. */
  beforeNext?: (tab: string, data: unknown) => boolean;
  /**
   * Runs first when Next is pressed. Return true when the tab did the step's own work (a lookup,
   * a save) and will move the walk on itself: Next then neither validates nor advances.
   */
  interceptNext?: (tab: string) => boolean;
  /**
   * Whether Next is the one filled button on `tab` (default true). Return false while something
   * else on the screen, or an unfinished step, is the better next action: Next stays pressable
   * but is drawn as a secondary button (MYK9-2993).
   */
  nextIsPrimary?: (tab: string, data: unknown) => boolean;
}

export interface EditPanelWrapperProps<T = Record<string, unknown>> {
  // Panel configuration
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';

  // Data management
  initialData: T;
  onSave: (data: T, context: EditPanelSaveContext) => Promise<void> | void;

  // Form configuration
  children: React.ReactNode;
  schema?: z.ZodSchema<T>; // NEW: Zod schema for validation
  validateData?: (data: T) => string[] | null; // LEGACY: console warning when used

  // Advanced features
  enableAutoSave?: boolean;
  autoSaveInterval?: number; // milliseconds
  showUnsavedWarning?: boolean;

  // Customization
  saveLabel?: string;
  /** 'outline' demotes Save while another control (e.g. a Next step) is the primary action. */
  saveVariant?: 'default' | 'outline';
  cancelLabel?: string;
  footerActions?: React.ReactNode;
  /** Replaces the whole footer while the body is doing its own task (MYK9-3282). */
  footerOverride?: React.ReactNode;
  headerActions?: React.ReactNode;
  className?: string;

  /**
   * "Delete ‹object›" at the far left of the footer (CRUD standard Phase 3).
   * Pass it only in edit mode and only for a viewer the server would let delete;
   * omitted, nothing renders. The wrapper owns the shared confirm dialog, blocks
   * its own Save and Close while that dialog is open, and closes itself once the
   * item is deleted.
   */
  onDelete?: EditPanelDeleteOption | undefined;

  variant?: EditPanelVariant;

  /**
   * `inline` only: filled with this form's close request (the same one Cancel
   * uses, so a dirty form raises the discard prompt and a save in flight holds
   * the form open and says "Still saving"). Cleared on unmount.
   */
  closeRequestRef?: React.MutableRefObject<(() => void) | null>;

  /** Filled with what a host needs to send the person elsewhere without losing typing. */
  leaveControlRef?: React.MutableRefObject<PanelLeaveControl | null>;

  /** `panel` only: the slide-out has finished closing (SlideOverPanel `onExited`). */
  onExited?: (() => void) | undefined;

  /** Tab walk: Next on every tab but the last in create mode. Needs `schema`. */
  steps?: EditPanelSteps;

  // For create forms where hasChanges tracking doesn't apply
  forceHasChanges?: boolean;

  /**
   * True while the panel holds input its form does not track (Add Dog's registry
   * number before the registration is saved, MYK9-1162). Counts as unsaved work
   * for the discard prompt and the route guard only; it never enables Save.
   */
  hasUntrackedInput?: boolean;

  /**
   * The confirmation toast shown once the save succeeds: "‹Name› saved" after
   * an edit, "‹Name› added" after a create (`savedMessage` / `addedMessage`).
   * Owned here so every save path confirms the same way and callers do not
   * fire their own. Omit only where the caller's toast carries a next-step
   * action the wrapper cannot express (Add Dog).
   */
  successMessage?: string | ((data: T) => string);

  /** Why Save is held right now (shown beside it), or omitted. */
  saveBlockedReason?: string;

  /** Keep the form mounted during a save, for content that holds its own typing (MYK9-3697). */
  keepContentWhileSaving?: boolean;

  // Callbacks
  onDataChange?: (data: T, hasChanges: boolean) => void;
  onValidationChange?: (isValid: boolean, errors: string[]) => void;
  onAutoSave?: (data: T) => Promise<void> | void;
  onValidationFail?: (firstErrorField: string) => void;
}
