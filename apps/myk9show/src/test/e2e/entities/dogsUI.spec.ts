import { test, expect, type Locator, type Page } from '@playwright/test';
import { signInAsSecretary, signInAsExhibitor } from '../helpers/testUsers';
import { chooseAction, openActionsMenu as openHeaderActionsMenu } from '../helpers/actionsMenu';
import { addFirstRegistration, isDogCreateResponse } from '../helpers/addDogRegistration';
import { expectDogsTitle } from '../helpers/dogsListTitle';

/**
 * UI-driven e2e tests for the Dogs section — secretary role.
 *
 * Covers: browse (search, filter, view toggle), create, detail page (tabs,
 * actions menu), edit panel (cancel/discard + save), delete, registrations
 * (add AKC/UKC, edit), and owner change.
 *
 * Strategy:
 *   - Add Dog A and Dog B with timestamped names so runs never collide.
 *   - Tests run serially so state persists across them.
 *   - Delete only Dog B at the end; Dog A remains as ongoing test data.
 *
 * Auth: credentials come from helpers/testUsers.ts.
 *
 * RLS assumptions:
 *   - migration 160 — secretary dog:create permission.
 *   - migration 161 — secretary can UPDATE any dog (incl. owner_id).
 *   - Soft-delete: deleted dogs disappear from the secretary's list view.
 *
 * EditPanelWrapper unsaved-changes warning:
 *   - Replaced window.confirm() with AlertDialog (our fix in this PR).
 *   - "Keep editing" = AlertDialogCancel; "Discard changes" = AlertDialogAction.
 *
 * DogDetailsMain stats bar:
 *   - The dogs query reads from offline-first replication, which omits the
 *     dog_registrations join. Stats now use useRegistrationsByDogQuery so the
 *     Registrations count reflects live PostgREST data.
 */

test.describe.configure({ mode: 'serial' });

const RUN_ID = Date.now();
const DOG_A_NAME = `E2E Dog A ${RUN_ID}`;
const DOG_B_NAME = `E2E Dog B ${RUN_ID}`;

// Jordan Ellis's person ID in the DB — used to select owner in the Create form.
// This is the person linked to the secretary fixture (E2E_SECRETARY_EMAIL).
const TEST_SECRETARY_PERSON_NAME = 'Jordan Ellis';
// Alice Martin (exhibitor fixture) — used as a non-self owner.
const ALICE_MARTIN_NAME = 'Alice Martin';

async function clickVisibleOption(page: Page, trigger: Locator, optionText: RegExp | string) {
  const listId = await trigger.getAttribute('aria-controls');
  const optionScope = listId
    ? page.locator(`[id="${listId}"]`)
    : page.locator('[role="listbox"]:visible').last();
  const option = optionScope.locator('[role="option"]').filter({ hasText: optionText }).first();
  await option.waitFor({ state: 'visible' });
  const box = await option.boundingBox();
  if (!box) throw new Error(`Unable to locate visible option: ${optionText.toString()}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function gotoDogsBrowse(page: Page) {
  await page.goto('/dogs', { waitUntil: 'networkidle' });
  await expectDogsTitle(page, 'Dogs');
}

async function gotoMyDogsBrowse(page: Page) {
  await page.goto('/dogs', { waitUntil: 'networkidle' });
  await expectDogsTitle(page, 'My Dogs');
}

/**
 * Select a BASE-UI/Radix Select option by the combobox's placeholder text.
 * Used where a trigger's visible label is not distinctive enough to target.
 */
async function selectByPlaceholder(page: Page, placeholder: string, optionText: RegExp | string) {
  const trigger = page.getByRole('combobox').filter({ hasText: placeholder });
  await trigger.click();
  await clickVisibleOption(page, trigger, optionText);
  await expect(page.getByRole('combobox').filter({ hasText: optionText })).toBeVisible();
}

/**
 * Select a Select option by the combobox's ACCESSIBLE NAME (MYK9-88). This is
 * both the more robust locator and a live assertion that the trigger is named:
 * if the label association regresses, getByRole finds nothing and the test
 * fails, rather than silently falling back to placeholder text.
 */
async function selectByAccessibleName(
  page: Page,
  name: RegExp | string,
  optionText: RegExp | string
) {
  const trigger = page.getByRole('combobox', { name });
  await expect(trigger).toBeVisible();
  await trigger.click();
  await clickVisibleOption(page, trigger, optionText);
  await expect(trigger).toContainText(optionText);
}

/**
 * Select a BASE-UI Select option by its trigger element id (e.g. "#organization").
 * The Registration form's combobox triggers all share generic placeholders
 * ("Select organization first", etc.), so id-based targeting is more reliable.
 */
async function selectById(page: Page, triggerId: string, optionText: RegExp | string) {
  const nativeSelect = page.locator(`select#${triggerId}`);
  if ((await nativeSelect.count()) > 0) {
    if (typeof optionText !== 'string') {
      throw new Error(`Native select requires a string option: ${optionText.toString()}`);
    }
    await nativeSelect.selectOption({ label: optionText });
    await expect(nativeSelect).toHaveValue(optionText);
    return;
  }

  const trigger = page.locator(`[role="combobox"]#${triggerId}`);
  await trigger.click();

  if (triggerId === 'organization' && typeof optionText === 'string') {
    await page.keyboard.press('Home');
    if (optionText.startsWith('UKC')) {
      await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Enter');
    await expect(trigger).toContainText(optionText);
    return;
  }

  if (triggerId === 'breed') {
    // The registration form's breed is a searchable combobox (MYK9-422): search,
    // then pick the option from its listbox.
    if (typeof optionText !== 'string') {
      throw new Error(`Breed search requires a string option: ${optionText.toString()}`);
    }
    await page.getByPlaceholder('Search breeds…').fill(optionText);
    await page
      .getByRole('listbox', { name: 'Breeds' })
      .getByRole('option', { name: optionText, exact: true })
      .click();
    await expect(trigger).toContainText(optionText);
    return;
  }

  // Options can remain mounted while their popover is closed; target only the
  // visible instance to avoid clicking a stale, hidden SelectItem.
  await clickVisibleOption(page, trigger, optionText);
  try {
    await expect(trigger).toContainText(optionText, { timeout: 1000 });
  } catch (error) {
    if (typeof optionText !== 'string') throw error;
    await trigger.click();
    await page.keyboard.type(optionText);
    await page.keyboard.press('Enter');
    await expect(trigger).toContainText(optionText);
  }
}

async function selectOwnerIfNeeded(page: Page, ownerName: string) {
  const ownerPicker = page.getByRole('combobox').filter({ hasText: 'Choose dog owner' });
  if ((await ownerPicker.count()) === 0) {
    await expect(page.getByRole('combobox').filter({ hasText: ownerName })).toBeVisible();
    return;
  }

  await ownerPicker.scrollIntoViewIfNeeded();
  await selectByPlaceholder(page, 'Choose dog owner', ownerName);
}

// ---------------------------------------------------------------------------
// Browse
// ---------------------------------------------------------------------------

test.describe('Dogs UI — Browse (secretary)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsSecretary(page);
  });

  test('browse page loads with dog cards and filter toolbar', async ({ page }) => {
    await gotoDogsBrowse(page);

    // Add Dog sits beside the list title (MYK9-2991) and stays in the header Actions menu.
    await expect(page.getByRole('button', { name: 'Add Dog', exact: true })).toBeVisible();
    await expect(
      (await openHeaderActionsMenu(page)).getByRole('option', { name: /^Add dog/ })
    ).toBeVisible();
    await page.keyboard.press('Escape');

    // The labelled "View:" view select replaces the old filter chips (MYK9-906);
    // Breed, Sex and Owner filters were cut (search still covers them).
    await expect(page.getByRole('combobox', { name: 'View: Dog views' })).toBeVisible();

    // Beside the list there is no Cards/Table toggle; staff get "Select dogs" for the table.
    await expect(page.getByRole('button', { name: 'Select dogs', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Table view', exact: true })).toHaveCount(0);
  });

  test('search filters the dog list', async ({ page }) => {
    await gotoDogsBrowse(page);
    const searchBox = page.getByPlaceholder('Search dogs');
    await searchBox.fill('Bella');
    await expect(page.getByText(/^Showing \d+ of \d+ dogs?\.$/)).toBeVisible();
    await searchBox.clear();
    // The count is quiet beside the list until the list is narrowed.
    await expect(page.getByText(/^Showing \d+ of \d+ dogs?\.$/)).toHaveCount(0);
  });

  test('Show select applies a status view and "Show all dogs" clears it', async ({ page }) => {
    await gotoDogsBrowse(page);
    await page.getByRole('combobox', { name: 'View: Dog views' }).click();
    await page.getByRole('option', { name: /^Active/ }).click();
    await expect(page.getByText(/^Showing \d+ of \d+ dogs?\.$/)).toBeVisible();
    await page.getByRole('button', { name: 'Show all dogs' }).click();
    await expect(page.getByText(/^Showing \d+ of \d+ dogs?\.$/)).toHaveCount(0);
  });

  test('select mode renders the dog table', async ({ page }) => {
    await gotoDogsBrowse(page);
    await page.getByRole('button', { name: 'Select dogs', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: /Name/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Breed/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Owner/i })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

test.describe('Dogs UI — Create (secretary)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsSecretary(page);
  });

  test('Add Dog A — panel opens, fills, submits, lands on detail page', async ({ page }) => {
    await gotoDogsBrowse(page);
    await chooseAction(page, /^Add dog/);
    await expect(page.getByRole('heading', { name: 'Add Dog' })).toBeVisible();

    // Dog A stays registration-free: the serial Registrations tests below add its AKC and UKC
    // registrations through the detail page, and a dog holds one per organization. A secretary
    // may skip the registration step (MYK9-1162).
    await page.getByRole('button', { name: 'No registration number yet' }).click();

    // Fill Essential tab — Sex and Owner are base-ui Selects, targeted by
    // accessible name so a naming regression fails here (MYK9-88).
    await page.getByLabel('Call Name').fill(DOG_A_NAME);
    await selectByAccessibleName(page, /^Sex/, /^Male/i);
    await page.getByLabel('Date of Birth').fill('2020-06-15');

    // Owner may already be pre-filled for the signed-in secretary.
    await selectOwnerIfNeeded(page, TEST_SECRETARY_PERSON_NAME);

    // Wait for POST to dogs table before navigating
    const createResponsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/dogs') && r.request().method() === 'POST',
      { timeout: 15000 }
    );

    // MYK9-931: Add Dog only shows on the last tab; earlier tabs stay clickable.
    await page
      .getByRole('dialog')
      .getByRole('tab', { name: /Optional details/i })
      .click();
    await page.getByRole('dialog').getByRole('button', { name: 'Add Dog', exact: true }).click();
    await createResponsePromise;

    // Should navigate directly to the new dog's detail page (our post-create redirect fix)
    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/, { timeout: 10000 });
    await expect(page.getByRole('heading', { name: DOG_A_NAME })).toBeVisible();
  });

  test('Add Dog B — panel submits and lands on detail page', async ({ page }) => {
    await gotoDogsBrowse(page);
    await chooseAction(page, /^Add dog/);
    await expect(page.getByRole('heading', { name: 'Add Dog' })).toBeVisible();

    // Registration comes first (MYK9-1162): registry and number, Find dog, details.
    await addFirstRegistration(page, page.getByRole('dialog'));
    await page.getByLabel('Call Name').fill(DOG_B_NAME);
    await selectByAccessibleName(page, /^Sex/, /Female/i);
    await page.getByLabel('Date of Birth').fill('2021-03-20');

    await selectOwnerIfNeeded(page, TEST_SECRETARY_PERSON_NAME);

    // A dog saved with a registration is created through the RPC, not a dogs POST.
    const createResponsePromise = page.waitForResponse(isDogCreateResponse, {
      timeout: 15000,
    });
    // MYK9-931: Add Dog only shows on the last tab; earlier tabs stay clickable.
    await page
      .getByRole('dialog')
      .getByRole('tab', { name: /Optional details/i })
      .click();
    await page.getByRole('dialog').getByRole('button', { name: 'Add Dog', exact: true }).click();
    await createResponsePromise;

    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/, { timeout: 10000 });
    await expect(page.getByRole('heading', { name: DOG_B_NAME })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Exhibitor own-dog CRUD
// ---------------------------------------------------------------------------

test.describe('Dogs UI — Exhibitor own-dog CRUD', () => {
  const EXHIBITOR_DOG_NAME = `E2E Exhibitor Dog ${RUN_ID}`;

  test.beforeEach(async ({ page }) => {
    await signInAsExhibitor(page);
  });

  async function navigateToExhibitorDog(page: Page) {
    await gotoMyDogsBrowse(page);
    await page.getByPlaceholder('Search dogs').fill(EXHIBITOR_DOG_NAME);
    const link = page.getByRole('link', { name: new RegExp(EXHIBITOR_DOG_NAME) }).first();
    await link.waitFor({ state: 'visible', timeout: 15000 });
    await link.click();
    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/);
  }

  test('exhibitor creates, edits, and deletes their own dog', async ({ page }) => {
    await gotoMyDogsBrowse(page);
    await chooseAction(page, /^Add dog/);
    await expect(page.getByRole('heading', { name: 'Add Dog' })).toBeVisible();

    // An exhibitor cannot skip the registration (MYK9-1162).
    await addFirstRegistration(page, page.getByRole('dialog'));
    await page.getByLabel('Call Name').fill(EXHIBITOR_DOG_NAME);
    await selectByAccessibleName(page, /^Sex/, /^Female/i);
    await page.getByLabel('Date of Birth').fill('2022-04-12');

    const createResponsePromise = page.waitForResponse(isDogCreateResponse, {
      timeout: 15000,
    });
    // MYK9-931: Add Dog only shows on the last tab; earlier tabs stay clickable.
    await page
      .getByRole('dialog')
      .getByRole('tab', { name: /Optional details/i })
      .click();
    await page.getByRole('dialog').getByRole('button', { name: 'Add Dog', exact: true }).click();
    await createResponsePromise;

    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/, { timeout: 10000 });
    await expect(page.getByRole('heading', { name: EXHIBITOR_DOG_NAME })).toBeVisible();

    // MYK9-928: Edit dog is the first item of the header Actions menu.
    await chooseAction(page, 'Edit dog');
    await expect(page.getByRole('heading', { name: 'Edit Dog' })).toBeVisible();
    await page.locator('input#color').fill('Blue Merle');

    const patchResponsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/dogs') && r.request().method() === 'PATCH',
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await patchResponsePromise;
    await expect(page.getByText(`${EXHIBITOR_DOG_NAME} saved`, { exact: true })).toHaveCount(1);

    await navigateToExhibitorDog(page);
    const deletedPath = new URL(page.url()).pathname;
    // Delete dog is the Edit panel's footer button, never a menu item (CRUD standard Phase 3).
    await chooseAction(page, 'Edit dog');
    await page.getByRole('button', { name: 'Delete dog', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();

    const deleteResponsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/rpc/soft_delete_dog'),
      { timeout: 15000 }
    );
    const confirm = page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete dog', exact: true });
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await deleteResponsePromise;

    // The list opens its first dog once the deleted one is gone, so the URL is the list or
    // another dog's page, never the deleted dog's.
    await expect(page.getByRole('alertdialog')).toBeHidden({ timeout: 10000 });
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 10000 }).not.toBe(deletedPath);
    await page.getByPlaceholder('Search dogs').fill(EXHIBITOR_DOG_NAME);
    await expect(page.getByRole('link', { name: new RegExp(EXHIBITOR_DOG_NAME) })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// Detail page — tabs and actions menu
// ---------------------------------------------------------------------------

test.describe('Dogs UI — Detail page (secretary)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsSecretary(page);
  });

  async function navigateToDogA(page: Page) {
    await gotoDogsBrowse(page);
    await page.getByPlaceholder('Search dogs').fill(DOG_A_NAME);
    await page.getByRole('link', { name: new RegExp(DOG_A_NAME) }).click();
    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/);
  }

  test('detail page shows hero, sidebar cards and secretary tabs', async ({ page }) => {
    await navigateToDogA(page);

    await expect(page.getByRole('heading', { name: DOG_A_NAME })).toBeVisible();
    await expect(page.getByRole('complementary').getByText('About')).toBeVisible();
    await expect(page.getByRole('complementary').getByText('Primary Contact')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Activity/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Registrations/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Health Records/i })).toBeVisible();

    // No page-level Edit button (exact to avoid matching inline "Edit Sex", "Edit Breed", etc.
    // aria-labels): Edit dog is the first item of the header Actions menu (MYK9-928).
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    const menu = await openHeaderActionsMenu(page);
    await expect(menu.getByRole('option').first()).toHaveText('Edit dog');
    await page.keyboard.press('Escape');
  });

  test('tab navigation stays on the same dog page', async ({ page }) => {
    await navigateToDogA(page);

    const tabs = ['Registrations', 'Health Records', 'Activity'];
    for (const tab of tabs) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page).toHaveURL(/\/dogs\/[0-9a-f-]{36}/);
      await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    }
  });

  test('actions menu shows Change Photo and Change Status, and no Delete', async ({ page }) => {
    await navigateToDogA(page);

    // The card has no ⋮ any more: every page action is in the header Actions menu
    // (CRUD standard decision 6).
    await expect(
      page.locator('[data-dog-identity]').getByRole('button', { name: 'More actions' })
    ).toHaveCount(0);
    const menu = await openHeaderActionsMenu(page);
    await expect(menu.getByRole('option', { name: /Change Photo/i })).toBeVisible();
    await expect(menu.getByRole('option', { name: /Change Status/i })).toBeVisible();
    // Delete dog is the Edit panel's footer button (CRUD standard Phase 3).
    await expect(menu.getByRole('option', { name: /Delete/i })).toHaveCount(0);

    await page.keyboard.press('Escape');
  });
});

// ---------------------------------------------------------------------------
// Edit panel — cancel (keep editing + discard) + save
// ---------------------------------------------------------------------------

test.describe('Dogs UI — Edit panel (secretary)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsSecretary(page);
  });

  async function openEditPanelForDogA(page: Page) {
    await page.goto('/dogs', { waitUntil: 'networkidle' });
    await page.getByPlaceholder('Search dogs').fill(DOG_A_NAME);
    await page.getByRole('link', { name: new RegExp(DOG_A_NAME) }).click();
    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/);
    await chooseAction(page, 'Edit dog');
    await expect(page.getByRole('heading', { name: 'Edit Dog' })).toBeVisible();
  }

  test('Cancel with changes shows AlertDialog; "Keep editing" keeps panel open', async ({
    page,
  }) => {
    await openEditPanelForDogA(page);

    // Use ID selector — getByLabel('Breed') also matches the inline "Edit Breed" button
    await page.locator('input#breed').fill('Belgian Malinois');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // AlertDialog should appear (not window.confirm — our fix replaced it)
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await expect(page.getByText('Discard changes?')).toBeVisible();

    // "Keep editing" dismisses the dialog and keeps panel open
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Dog' })).toBeVisible();

    // Cancel again → Discard changes → panel closes
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Dog' })).not.toBeVisible();
  });

  test('Save Changes persists the color field', async ({ page }) => {
    await openEditPanelForDogA(page);

    await page.locator('input#color').fill('Black and Tan');

    const patchResponsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/dogs') && r.request().method() === 'PATCH',
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await patchResponsePromise;

    // Panel closes and success toast appears
    await expect(page.getByRole('heading', { name: 'Edit Dog' })).not.toBeVisible();
    await expect(page.getByText(`${DOG_A_NAME} saved`, { exact: true })).toHaveCount(1);
  });
});

// ---------------------------------------------------------------------------
// Delete — cancel + confirm (Dog B only)
// ---------------------------------------------------------------------------

test.describe('Dogs UI — Delete (secretary)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsSecretary(page);
  });

  async function navigateToDogB(page: Page) {
    await page.goto('/dogs', { waitUntil: 'networkidle' });
    await page.getByPlaceholder('Search dogs').fill(DOG_B_NAME);
    await page
      .getByRole('link', { name: new RegExp(DOG_B_NAME) })
      .first()
      .click();
    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/);
  }

  test('Delete dialog cancel keeps dog on the page', async ({ page }) => {
    await navigateToDogB(page);
    await chooseAction(page, 'Edit dog');
    await page.getByRole('button', { name: 'Delete dog', exact: true }).click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    // Dog name appears in the dialog confirmation text
    await expect(dialog.getByText(new RegExp(DOG_B_NAME))).toBeVisible();

    await dialog.getByRole('button', { name: 'Keep it' }).click();
    // Still on Dog B detail page
    await expect(page).toHaveURL(/\/dogs\/[0-9a-f-]{36}$/);
  });

  test('Confirm delete navigates to /dogs and dog no longer appears', async ({ page }) => {
    await navigateToDogB(page);
    const deletedPath = new URL(page.url()).pathname;
    await chooseAction(page, 'Edit dog');
    await page.getByRole('button', { name: 'Delete dog', exact: true }).click();

    await expect(page.getByRole('alertdialog')).toBeVisible();

    // Soft-delete calls the soft_delete_dog RPC, not a direct dogs table DELETE
    const deleteResponsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/rpc/soft_delete_dog'),
      { timeout: 15000 }
    );

    // The confirm button names the object — exact match avoids the "Delete" menu item
    const confirm = page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete dog', exact: true });
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await deleteResponsePromise;

    await expect(page.getByRole('alertdialog')).toBeHidden({ timeout: 10000 });
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 10000 }).not.toBe(deletedPath);

    // Dog B should no longer appear in the list
    await expect(async () => {
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByPlaceholder('Search dogs').fill(DOG_B_NAME);
      await expect(page.getByRole('link', { name: new RegExp(DOG_B_NAME) })).toHaveCount(0);
    }).toPass({ timeout: 15000 });
  });
});

// ---------------------------------------------------------------------------
// Registrations — add AKC + UKC, edit one
// ---------------------------------------------------------------------------

test.describe('Dogs UI — Registrations (secretary)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsSecretary(page);
  });

  async function navigateToDogA(page: Page) {
    await page.goto('/dogs', { waitUntil: 'networkidle' });
    await page.getByPlaceholder('Search dogs').fill(DOG_A_NAME);
    const link = page.getByRole('link', { name: new RegExp(DOG_A_NAME) }).first();
    await link.waitFor({ state: 'visible', timeout: 15000 });
    await link.click();
    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/);
  }

  test('Add AKC registration via detail page Add registration', async ({ page }) => {
    await navigateToDogA(page);

    await page.getByRole('button', { name: 'Add registration' }).click();
    await expect(page.getByRole('heading', { name: 'Add Registration' })).toBeVisible();

    await selectById(page, 'organization', 'AKC (American Kennel Club)');
    await page.locator('input#registeredName').fill('CH E2E Dog A Test Champion');
    await selectById(page, 'breed', 'Golden Retriever');
    await page.locator('input#registrationNumber').fill('SR12345678');

    const responsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/dog_registrations') && r.request().method() === 'POST',
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: 'Add Registration', exact: true }).click();
    await responsePromise;

    // The detail page badge/sidebar should reflect the live registrations query.
    await expect(page.getByRole('tab', { name: /Registrations\s+1/i })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText('SR12345678').first()).toBeVisible();
    await expect(page.getByText('CH E2E Dog A Test Champion').first()).toBeVisible();
  });

  test('Add UKC registration to same dog (live count goes to 2)', async ({ page }) => {
    await navigateToDogA(page);

    await page.getByRole('button', { name: 'Add registration' }).click();
    await expect(page.getByRole('heading', { name: 'Add Registration' })).toBeVisible();

    await selectById(page, 'organization', 'UKC (United Kennel Club)');
    await page.locator('input#registeredName').fill('E2E Dog A UKC');
    await selectById(page, 'breed', 'Akita');
    await page.locator('input#registrationNumber').fill('UKC-987654');

    const responsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/dog_registrations') && r.request().method() === 'POST',
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: 'Add Registration', exact: true }).click();
    await responsePromise;

    await expect(page.getByRole('tab', { name: /Registrations\s+2/i })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText('UKC-987654').first()).toBeVisible();
    await expect(page.getByText('SR12345678').first()).toBeVisible();
  });

  test('Edit a registration changes the registration number', async ({ page }) => {
    await navigateToDogA(page);
    await page.getByRole('tab', { name: /Registrations/i }).click();

    // Open the AKC card's ⋮ menu — the AKC card contains "SR12345678"
    const akcCard = page.locator('div.bg-card-secondary').filter({ hasText: 'SR12345678' });
    await akcCard.getByRole('button').first().click();
    await page.getByRole('menuitem', { name: /Edit/i }).click();
    await expect(page.getByRole('heading', { name: 'Edit Registration' })).toBeVisible();

    await page.locator('input#registrationNumber').fill('SR99999999');

    const responsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/dog_registrations') && r.request().method() === 'PATCH',
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await responsePromise;

    await expect(page.getByText('SR99999999').first()).toBeVisible();
    await expect(page.getByText('SR12345678')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// Owner — change a dog's owner via Edit panel
// ---------------------------------------------------------------------------

test.describe('Dogs UI — Owner change (secretary)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsSecretary(page);
  });

  async function navigateToDogA(page: Page) {
    await page.goto('/dogs', { waitUntil: 'networkidle' });
    await page.getByPlaceholder('Search dogs').fill(DOG_A_NAME);
    const link = page.getByRole('link', { name: new RegExp(DOG_A_NAME) }).first();
    await link.waitFor({ state: 'visible', timeout: 15000 });
    await link.click();
    await page.waitForURL(/\/dogs\/[0-9a-f-]{36}$/);
  }

  test('Owner select shows in Edit Dog and lists multiple people', async ({ page }) => {
    await navigateToDogA(page);
    await chooseAction(page, 'Edit dog');
    await expect(page.getByRole('heading', { name: 'Edit Dog' })).toBeVisible();

    // OwnerSelectionField waits for the people query — let the select attach
    // before scrolling. The panel renders Basic Info fields immediately but
    // the Owner block is below the fold and depends on usePeopleQuery.
    // Wait for the enabled (post-load) select — OwnerSelectionField renders
    // a disabled <select id="ownerId"> while usePeopleQuery loads, then
    // re-mounts as the enabled element. Targeting :not([disabled]) avoids
    // a "Element is not attached" race during the swap.
    const ownerSelect = page.locator('select#ownerId:not([disabled])');
    await ownerSelect.waitFor({ state: 'attached', timeout: 10000 });
    await ownerSelect.scrollIntoViewIfNeeded();
    await expect(ownerSelect).toBeVisible();

    // Should have at least our two known test people as options
    expect(
      await ownerSelect.locator('option', { hasText: TEST_SECRETARY_PERSON_NAME }).count()
    ).toBeGreaterThan(0);
    expect(
      await ownerSelect.locator('option', { hasText: ALICE_MARTIN_NAME }).count()
    ).toBeGreaterThan(0);

    // Close without saving
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('Change owner from Jordan Ellis to Alice Martin and back', async ({ page }) => {
    await navigateToDogA(page);

    // First change: → Alice Martin
    await chooseAction(page, 'Edit dog');
    await expect(page.getByRole('heading', { name: 'Edit Dog' })).toBeVisible();
    // Wait for the enabled (post-load) select — OwnerSelectionField renders
    // a disabled <select id="ownerId"> while usePeopleQuery loads, then
    // re-mounts as the enabled element. Targeting :not([disabled]) avoids
    // a "Element is not attached" race during the swap.
    const ownerSelect = page.locator('select#ownerId:not([disabled])');
    await ownerSelect.waitFor({ state: 'attached', timeout: 10000 });
    await ownerSelect.scrollIntoViewIfNeeded();

    // Find Alice's option value (id) and select by value
    const aliceOption = ownerSelect.locator('option', { hasText: ALICE_MARTIN_NAME }).first();
    const aliceValue = await aliceOption.getAttribute('value');
    expect(aliceValue).toBeTruthy();
    await ownerSelect.selectOption(aliceValue!);

    const patchResponsePromise = page.waitForResponse(
      r => r.url().includes('/rest/v1/dogs') && r.request().method() === 'PATCH',
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await patchResponsePromise;
    await expect(page.getByText(`${DOG_A_NAME} saved`, { exact: true })).toHaveCount(1);

    // Confirm via reload + reopen edit — the select#ownerId value is the
    // authoritative owner state (PATCH might have appeared to succeed
    // pre-migration-161 but RLS silently affected 0 rows; checking the select
    // value detects that regression).
    await page.reload({ waitUntil: 'networkidle' });
    await chooseAction(page, 'Edit dog');
    await expect(page.getByRole('heading', { name: 'Edit Dog' })).toBeVisible();
    const ownerSelect2 = page.locator('select#ownerId:not([disabled])');
    await ownerSelect2.waitFor({ state: 'attached', timeout: 10000 });
    await ownerSelect2.scrollIntoViewIfNeeded();
    await expect(ownerSelect2).toHaveValue(aliceValue!);

    // Restore: change back to Jordan Ellis so other test runs aren't affected
    const secretaryOption = ownerSelect2
      .locator('option', { hasText: TEST_SECRETARY_PERSON_NAME })
      .first();
    const secretaryValue = await secretaryOption.getAttribute('value');
    expect(secretaryValue).toBeTruthy();
    await ownerSelect2.selectOption(secretaryValue!);

    const patch2Promise = page.waitForResponse(
      r => r.url().includes('/rest/v1/dogs') && r.request().method() === 'PATCH',
      { timeout: 15000 }
    );
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await patch2Promise;
  });
});
