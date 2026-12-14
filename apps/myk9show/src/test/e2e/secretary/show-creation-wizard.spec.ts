import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsSecretary } from '../uat/shared/auth';
import { currentMonthWizardDates } from '../shared/wizardDates';
import { ADD_TRIALS_SHOW_ID } from '../uat/shared/seededShows';
import { PHONE_AT_150_PERCENT_ZOOM, expectNoHorizontalScroll } from '../shared/horizontalOverflow';
import { WIZARD_STEP, openWizardStep } from '../shared/wizardStep';

test.describe('Trial Secretary - Show Creation Wizard', () => {
  test('secretary can open the show creation wizard', async ({ page }) => {
    await signInAsSecretary(page, '/secretary/create-show/wizard');

    await expect(page).toHaveURL(/\/secretary\/create-show\/wizard/);
    await expect(page.getByRole('heading', { name: 'Add Show', level: 2 })).toBeVisible({
      timeout: 15000,
    });
  });

  test('Step 1 (Basics) renders current required show details', async ({ page }) => {
    await signInAsSecretary(page, '/secretary/create-show/wizard');

    await expect(page.getByRole('heading', { name: 'Basics' })).toBeVisible();
    await expect(page.getByLabel(/Show Name/i)).toBeVisible();
    await expect(page.getByLabel(/Organization/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Show Dates/i })).toBeVisible();
    await expect(page.getByLabel(/Location/i)).toBeVisible();
    // MYK9-3047: the entry period is on Entries and the officials on Officials.
    await expect(page.getByRole('button', { name: /Entry Period/i })).toHaveCount(0);
    await expect(page.getByLabel(/^Chair[\s*]*\(required\)/)).toHaveCount(0);
    await expect(page.getByText(/\d+ items? remaining/i)).toBeVisible();

    await openWizardStep(page, WIZARD_STEP.ENTRIES);
    await expect(page.getByRole('button', { name: /Entry Period/i })).toBeVisible();
    await openWizardStep(page, WIZARD_STEP.OFFICIALS);
    await expect(page.getByLabel(/^Chair[\s*]*\(required\)/)).toBeVisible();
    await expect(page.getByLabel(/^Secretary[\s*]*\(required\)/)).toBeVisible();
    await openWizardStep(page, WIZARD_STEP.BASICS);

    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(
      page.getByRole('status').filter({ hasText: /\d+ items? needs? attention/i })
    ).toContainText(/\d+ items? needs? attention/i);
  });

  // MYK9-643: at 150% zoom on a phone the breadcrumb, the clone picker and
  // "Locate address" pushed the page 92px sideways.
  test('Step 1 does not scroll sideways at 150% zoom on a phone', async ({ page }) => {
    await page.setViewportSize(PHONE_AT_150_PERCENT_ZOOM);
    await signInAsSecretary(page, '/secretary/create-show/wizard');
    await expect(page.getByRole('heading', { name: 'Basics' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Locate address/i })).toBeVisible();
    await expectNoHorizontalScroll(page, 'show wizard step 1');
  });

  // MYK9-643: every one of these measured 40px (the Back button 32px) at
  // 390x844, under docs/INTENT.md's 44px floor.
  test('every Step 1 control meets the 44px touch floor at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAsSecretary(page, '/secretary/create-show/wizard');
    await expect(page.getByRole('heading', { name: 'Basics' })).toBeVisible({ timeout: 15000 });

    const controls = {
      Back: page.getByTestId('show-creation-wizard-header').getByRole('button', { name: 'Back' }),
      'Show Name': page.getByLabel(/Show Name/i),
      Organization: page.getByLabel(/Organization/i),
      'Show Dates': page.getByRole('button', { name: /Show Dates/i }),
      'Locate address': page.getByRole('button', { name: /Locate address/i }),
    };
    await expectTouchFloor(controls);

    // The fields that moved off Basics keep the floor on their own steps (MYK9-3047).
    await openWizardStep(page, WIZARD_STEP.ENTRIES);
    await expectTouchFloor({ 'Entry Period': page.getByRole('button', { name: /Entry Period/i }) });
    await openWizardStep(page, WIZARD_STEP.OFFICIALS);
    await expectTouchFloor({ Chair: page.getByRole('button', { name: /^(?:Select )?Chair\b/i }) });
  });

  test('Basics and Entries expose the date ranges and premium style options', async ({ page }) => {
    await signInAsSecretary(page, '/secretary/create-show/wizard');
    // A clone fills the rest of Basics, so the show dates alone let Next through.
    await selectFirstShowToClone(page);

    const dates = currentMonthWizardDates();
    await selectRange(page, page.getByRole('button', { name: /Show Dates/i }), {
      start: dates.show.start.pick,
      end: dates.show.end.pick,
    });
    const showRange = new RegExp(`${dates.show.start.display}.*${dates.show.end.display}`, 'i');
    await expect(page.locator('#show-dates')).toContainText(showRange);

    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(
      page.getByLabel('Wizard progress').getByText('Step 2 of 6', { exact: true })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Entry dates and fees' })).toBeVisible();

    // Premium List Style + armband are collapsed by default under "More options".
    await page.getByRole('button', { name: /More options/i }).click();
    await page.getByLabel('Premium List Style').click();
    for (const label of [
      'Monogram (default)',
      'Banner',
      'Headline',
      'Magazine',
      'Poster',
      'Gazette',
      'Field Guide',
      'Heritage',
    ]) {
      await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
    }
    await page.keyboard.press('Escape');

    await selectRange(page, page.getByRole('button', { name: /Entry Period/i }), {
      start: dates.entry.start.pick,
      end: dates.entry.end.pick,
    });
    const entryRange = new RegExp(`${dates.entry.start.display}.*${dates.entry.end.display}`, 'i');
    await expect(page.locator('#show-entry-period')).toContainText(entryRange);

    // The two ranges stay independent: picking the entry period left the show dates alone.
    await openWizardStep(page, WIZARD_STEP.BASICS);
    await expect(page.getByRole('heading', { name: 'Basics' })).toBeVisible();
    await expect(page.locator('#show-dates')).toContainText(showRange);
  });

  test('secretary can clone a previous show into the wizard and continue reviewing fields', async ({
    page,
  }) => {
    await signInAsSecretary(page, '/secretary/create-show/wizard');

    const sourceName = await selectFirstShowToClone(page);

    await expect(page.getByText(sourceName, { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel(/Show Name/i)).toHaveValue(sourceName);
    await expect(page.locator('#show-dates')).toContainText(/select show start and end dates/i);
    await expect(page.getByText(/\d+ items? remaining/i)).toBeVisible();

    // A clone leaves the entry window empty too; it is on Entries now (MYK9-3047).
    await openWizardStep(page, WIZARD_STEP.ENTRIES);
    await expect(page.locator('#show-entry-period')).toContainText(
      /select entry open and close dates/i
    );
  });

  test('cloning over a typed name and fee asks first and keeps them on cancel (MYK9-2958)', async ({
    page,
  }) => {
    await signInAsSecretary(page, '/secretary/create-show/wizard');

    const showName = page.getByLabel(/Show Name/i);
    await expect(showName).toBeVisible({ timeout: 15000 });
    await showName.fill('Autumn Test Trial');
    // The fee is on Entries and the clone picker on Basics (MYK9-3047).
    await openWizardStep(page, WIZARD_STEP.ENTRIES);
    const preEntryFee = page.getByLabel(/Pre-Entry Fee/i);
    await preEntryFee.fill('47');
    await preEntryFee.blur();
    await openWizardStep(page, WIZARD_STEP.BASICS);

    const sourceName = await selectFirstShowToClone(page);

    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Autumn Test Trial');
    await expect(confirm).toContainText('$47.00');
    await confirm.getByRole('button', { name: "Keep what I've entered" }).click();
    await expect(showName).toHaveValue('Autumn Test Trial');
    await openWizardStep(page, WIZARD_STEP.ENTRIES);
    await expect(page.getByLabel(/Pre-Entry Fee/i)).toHaveValue(/47/);
    await openWizardStep(page, WIZARD_STEP.BASICS);

    await selectFirstShowToClone(page);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Replace with clone' }).click();
    await expect(showName).toHaveValue(sourceName);
    await expect(page.locator('#show-dates')).toContainText(/select show start and end dates/i);
  });

  test('secretary can set new dates after cloning and continue to trial review', async ({
    page,
  }) => {
    await signInAsSecretary(page, '/secretary/create-show/wizard');

    await selectFirstShowToClone(page);

    const dates = currentMonthWizardDates();
    await selectRange(page, page.getByRole('button', { name: /Show Dates/i }), {
      start: dates.show.start.pick,
      end: dates.show.end.pick,
    });
    await page.getByRole('button', { name: /^Next$/ }).click();

    await selectRange(page, page.getByRole('button', { name: /Entry Period/i }), {
      start: dates.entry.start.pick,
      end: dates.entry.end.pick,
    });
    await page.getByRole('button', { name: /^Next$/ }).click();

    await selectFirstChairman(page);
    await selectFirstSecretary(page);

    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(
      page.getByLabel('Wizard progress').getByText('Step 4 of 6', { exact: true })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Trials \(\d+\)$/ })).toBeVisible();
  });

  test('Add Trials mode lands on trial configuration with AKC event number guidance', async ({
    page,
  }) => {
    // MYK9-758: before this show's trials are known, the step must never offer
    // an ENABLED "Add First Trial" -- the show has trials. A flash can be too
    // brief for a polled assertion, so record it from the first paint.
    await page.addInitScript(() => {
      const flag = '__myk9SawEnabledAddFirstTrial';
      const scan = () => {
        for (const button of document.querySelectorAll('button')) {
          if (button.textContent?.trim() === 'Add First Trial' && !button.disabled) {
            (window as unknown as Record<string, boolean>)[flag] = true;
          }
        }
      };
      new MutationObserver(scan).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['disabled'],
        characterData: true,
      });
    });
    await signInAsSecretary(
      page,
      `/secretary/create-show/wizard?showId=${ADD_TRIALS_SHOW_ID}&mode=add-trials`
    );

    await expect(page.getByRole('heading', { name: 'Add Trials', level: 2 })).toBeVisible({
      timeout: 15000,
    });
    await expect(
      page.getByLabel('Wizard progress').getByText('Step 4 of 6', { exact: true })
    ).toBeVisible();

    // The seeded show already has trials, so once they load the banner names
    // them and the action reads "Add Another Trial" (#2373); until then it is
    // a disabled, neutral "Add Trial" (MYK9-758). Wait for the loaded state;
    // the banner check also fails on the seed, not on a missing button, if the
    // show ever has no trials (MYK9-755).
    await expect(page.getByText(/\d+ existing trials?/)).toBeVisible({ timeout: 15000 });
    const addTrialAction = page
      .getByRole('button', { name: 'Add Another Trial', exact: true })
      .first();
    await expect(addTrialAction).toBeEnabled({ timeout: 15000 });
    expect(
      await page.evaluate(() =>
        Boolean((window as unknown as Record<string, boolean>).__myk9SawEnabledAddFirstTrial)
      ),
      'an enabled "Add First Trial" was offered for a show that has trials'
    ).toBe(false);
    await addTrialAction.click();

    await expect(page.getByPlaceholder('Required: AKC event number')).toBeVisible();
    await expect(page.getByLabel(/Trial Type/i)).toBeVisible();
  });
});

async function selectFirstShowToClone(page: Page) {
  const cloneTrigger = page.getByRole('button', { name: 'Select an existing show to clone' });
  await expect(cloneTrigger).toBeVisible({ timeout: 15000 });
  await cloneTrigger.click();

  const search = page.getByPlaceholder('Search shows...');
  await expect(search).toBeVisible();

  const cloneDialog = page.getByRole('dialog').filter({ has: search });
  await expect(cloneDialog).toBeVisible();

  const firstShow = cloneDialog.getByRole('button').first();
  await expect(firstShow).toBeVisible();
  const sourceName = (await firstShow.locator('span').first().textContent())?.trim();
  expect(sourceName).toBeTruthy();
  await firstShow.click();
  await expect(search).not.toBeVisible();

  return sourceName!;
}

async function selectFirstChairman(page: Page) {
  await selectFirstOfficial(page, 'Chair', 'Search chair…');
}

/**
 * MYK9-510 / ADR-011. The app shell's `main` used to declare `overflow-auto`,
 * which made it the nearest scroll container for everything inside it while
 * the DOCUMENT was what actually scrolled — so every `position: sticky` box
 * under the shell was pinned inside a box that never moved and scrolled away.
 *
 * These assertions are rendered geometry on purpose. A class-list check
 * (`toHaveClass(/sticky/)`) passed throughout the entire period the header was
 * inert, because the class was always there; only the scrollport was wrong.
 */
test.describe('Show Creation Wizard - sticky chrome (MYK9-510)', () => {
  for (const viewport of [
    { name: 'desktop', width: 1440, height: 600 },
    { name: 'phone', width: 390, height: 600 },
  ]) {
    test(`the wizard header stays pinned while the page scrolls at ${viewport.width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await signInAsSecretary(page, '/secretary/create-show/wizard');

      const header = page.getByTestId('show-creation-wizard-header');
      const steps = page.getByTestId('show-creation-wizard-steps');
      await expect(header).toBeVisible({ timeout: 30000 });
      await expect(steps).toBeVisible();

      // Known answer first: on a page that cannot scroll, "the header did not
      // move" is true of a plainly-static header too.
      const scrollable = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight
      );
      expect(
        scrollable,
        'the wizard page must be scrollable for this to mean anything'
      ).toBeGreaterThan(200);

      // Park at the top and let it settle first. The page performs its own
      // scrolls on mount (field focus, draft banner), so a measurement taken
      // straight after load can land mid-flight and read a header that is
      // still travelling — that made this flake at ~4px when run alongside
      // other specs.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForFunction(() => window.scrollY === 0);
      await page.waitForTimeout(200);
      const stepsTopAtRest = await steps.evaluate(el => el.getBoundingClientRect().top);

      // Two scrolled samples, not rest-vs-scrolled: at rest the header already
      // sits at the chrome height, so "it did not move" would be trivially
      // true. A header that is NOT pinned travels between these two.
      await page.evaluate(() => window.scrollBy(0, 400));
      await page.waitForTimeout(300);
      expect(
        await page.evaluate(() => window.scrollY),
        'the document must be what scrolled'
      ).toBeGreaterThan(0);
      const headerTopFirst = await header.evaluate(el => el.getBoundingClientRect().top);

      await page.evaluate(() => window.scrollBy(0, 400));
      await page.waitForTimeout(300);
      const headerTopSecond = await header.evaluate(el => el.getBoundingClientRect().top);

      expect(
        Math.abs(headerTopSecond - headerTopFirst),
        `wizard header top moved from ${headerTopFirst} to ${headerTopSecond} across 400px of scroll`
      ).toBeLessThanOrEqual(1);

      // It must be pinned BELOW the fixed app bar, not behind it and not
      // carried off the top of the viewport.
      // --app-top-inset is declared as `var(--app-header-height)`, so reading
      // the custom property back returns that literal, not a length. Resolve it
      // the only way CSS will: give a probe element that height and measure it.
      const topInset = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.cssText =
          'position:absolute;top:0;left:0;width:1px;visibility:hidden;height:var(--app-top-inset,3rem)';
        document.body.appendChild(probe);
        const height = probe.getBoundingClientRect().height;
        probe.remove();
        return height;
      });
      expect(
        Math.abs(headerTopSecond - topInset),
        `wizard header top ${headerTopSecond} must sit at the fixed chrome height ${topInset}`
      ).toBeLessThanOrEqual(2);

      // The step indicator sticks too, and clears the header rather than
      // sliding under it.
      const stepsTopAfter = await steps.evaluate(el => el.getBoundingClientRect().top);
      expect(
        stepsTopAfter,
        `step indicator top ${stepsTopAfter} must not rise above where it started (${stepsTopAtRest})`
      ).toBeLessThanOrEqual(stepsTopAtRest + 1);
      const headerBottom = await header.evaluate(el => el.getBoundingClientRect().bottom);
      expect(
        stepsTopAfter,
        `step indicator top ${stepsTopAfter} must clear the sticky header bottom ${headerBottom}`
      ).toBeGreaterThanOrEqual(headerBottom - 1);

      // Structural, LAST on purpose: the geometry above is the real proof, and
      // an assertion placed ahead of it would short-circuit the shell
      // regression this test exists to catch. This one only names the cause.
      expect(
        await page
          .locator('[data-layout="app-shell-main"]')
          .evaluate(el => getComputedStyle(el).overflow),
        'the app shell main must leave overflow visible (ADR-011)'
      ).toBe('visible');
    });
  }
});

async function selectFirstSecretary(page: Page) {
  await selectFirstOfficial(page, 'Secretary', 'Search secretary…');
}

async function selectFirstOfficial(page: Page, label: string, searchPlaceholder: string) {
  const trigger = page.getByRole('button', { name: new RegExp(`^(?:Select )?${label}\\b`, 'i') });
  await expect(trigger).toBeVisible();
  await trigger.click();

  const search = page.getByPlaceholder(searchPlaceholder);
  await expect(search).toBeVisible();

  const popover = page.getByRole('dialog').filter({ has: search });
  const firstPerson = popover.locator('[data-group-key]').first();
  await expect(firstPerson).toBeVisible();
  await firstPerson.click();
  await expect(search).not.toBeVisible();
}

async function selectRange(page: Page, trigger: Locator, dates: { start: RegExp; end: RegExp }) {
  await trigger.click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('grid') });
  await expect(dialog).toBeVisible();
  await clickCalendarDay(dialog, dates.start);
  await clickCalendarDay(dialog, dates.end);
  const done = dialog.getByRole('button', { name: 'Done' });
  await expect(done).toBeVisible();
  // The Base UI popover can briefly reposition after range selection; DOM click
  // keeps this helper from failing on Playwright-only actionability jitter.
  await done.evaluate((button: HTMLButtonElement) => button.click());
  await expect(dialog).not.toBeVisible();
}

async function clickCalendarDay(dialog: Locator, name: RegExp) {
  const day = dialog.getByRole('button', { name }).first();
  await expect(day).toBeVisible();
  await day.click();
}

test.describe('Show Creation Wizard - fields clear the sticky chrome (MYK9-764)', () => {
  for (const viewport of [
    { name: 'desktop', width: 1440, height: 600 },
    { name: 'phone', width: 390, height: 600 },
  ]) {
    test(`a field scrolled or tabbed to lands below the step indicator at ${viewport.width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await signInAsSecretary(page, '/secretary/create-show/wizard');

      const steps = page.getByTestId('show-creation-wizard-steps');
      const showName = page.getByLabel(/Show Name/i);
      await expect(steps).toBeVisible({ timeout: 30000 });
      await expect(showName).toBeVisible();
      // Past the mount-time focus, so it cannot move the page under us.
      await page.waitForTimeout(600);

      const parkAtBottom = async () => {
        await page.evaluate(() =>
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
        );
        await expect
          .poll(() => showName.evaluate(el => el.getBoundingClientRect().top), {
            message: 'the field must start above the viewport for this to mean anything',
          })
          .toBeLessThan(0);
      };
      const expectClearOfChrome = async (how: string, maxGap = Infinity) => {
        await expect
          .poll(
            async () => {
              const [fieldTop, stepsBottom] = await Promise.all([
                showName.evaluate(el => el.getBoundingClientRect().top),
                steps.evaluate(el => el.getBoundingClientRect().bottom),
              ]);
              // Clear of the chrome (and, for a top-aligned scroll, not pushed
              // needlessly far below it: Chrome centres a focus scroll instead).
              return fieldTop >= stepsBottom && fieldTop - stepsBottom <= maxGap
                ? 'clear'
                : `${how}: field top ${fieldTop}, step indicator bottom ${stepsBottom}`;
            },
            { timeout: 3000 }
          )
          .toBe('clear');
        expect(
          await page.evaluate(() => window.scrollY),
          `${how}: did not clamp at 0`
        ).toBeGreaterThan(0);
      };

      // scrollIntoView (also what hash links and the validation banner use),
      // aligned to the top: the worst case.
      await parkAtBottom();
      await showName.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      await expectClearOfChrome('scrollIntoView', 40);

      // Keyboard focus: Tab onto the field from the control before it, which is
      // focused without scrolling. Chrome centres a focus scroll, which in this
      // 600px window would leave the field just under the step indicator; the
      // form's focus handler re-reveals it clear of the chrome.
      await parkAtBottom();
      await showName.evaluate(el => {
        const focusables = [
          ...document.querySelectorAll<HTMLElement>(
            'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"]), select, textarea, a[href]'
          ),
        ].filter(node => node.offsetParent !== null);
        const index = focusables.indexOf(el as HTMLElement);
        focusables[index - 1]?.focus({ preventScroll: true });
      });
      await page.keyboard.press('Tab');
      await expect(showName).toBeFocused();
      await expectClearOfChrome('Tab');
    });

    test(`tabbing onto the wizard's own sticky Back button does not scroll the page at ${viewport.width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await signInAsSecretary(page, '/secretary/create-show/wizard');

      const back = page.getByTestId('show-creation-wizard-header').getByRole('button').first();
      await expect(back).toBeVisible({ timeout: 30000 });
      await page.waitForTimeout(600);
      await page.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      const before = await page.evaluate(() => window.scrollY);

      // Focus via the keyboard path: Shift+Tab from the next focusable control.
      await back.evaluate(el => {
        const focusables = [
          ...document.querySelectorAll<HTMLElement>(
            'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"]), select, textarea, a[href]'
          ),
        ].filter(node => node.offsetParent !== null);
        focusables[focusables.indexOf(el as HTMLElement) + 1]?.focus({ preventScroll: true });
      });
      await page.keyboard.press('Shift+Tab');
      await expect(back).toBeFocused();
      await page.waitForTimeout(400);

      expect(
        await page.evaluate(() => window.scrollY),
        'focusing the sticky Back button scrolled the page'
      ).toBe(before);
    });
  }
});

/**
 * MYK9-2972: the progress indicator is one slim strip, so the first field starts high on a phone.
 * It was a 168px boxed card at 375px; the strip is about 63px.
 */
test.describe('Show Creation Wizard - compact progress strip (MYK9-2972)', () => {
  test('the strip stays slim and names the current step at 375', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await signInAsSecretary(page, '/secretary/create-show/wizard');

    const steps = page.getByTestId('show-creation-wizard-steps');
    await expect(steps).toBeVisible({ timeout: 30000 });
    await expect(steps.getByText('Step 1 of 6', { exact: true })).toBeVisible();
    await expect(steps.getByTestId('wizard-step-current-name')).toHaveText('Basics');
    const height = await steps.evaluate(el => el.getBoundingClientRect().height);
    expect(height).toBeLessThan(90);
  });
});

async function expectTouchFloor(controls: Record<string, Locator>): Promise<void> {
  for (const [name, control] of Object.entries(controls)) {
    const box = await control.boundingBox();
    expect(box, `${name} must be rendered`).not.toBeNull();
    // Rounded: layout lands a 44px box on 43.99997 after sub-pixel scaling.
    const height = Math.round(box!.height);
    expect(height, `${name} is ${Math.round(box!.width)}x${height}`).toBeGreaterThanOrEqual(44);
  }
}
