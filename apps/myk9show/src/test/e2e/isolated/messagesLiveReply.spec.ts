import { expect, test, type Browser, type Page } from '@playwright/test';
import { getIsolatedAdminClient, isIsolatedTarget } from '../helpers/isolatedFixtures';
import { TEST_USERS, signInAsExhibitor, signInAsSecretary } from '../helpers/testUsers';

/**
 * MYK9-3237 (verifier gap of MYK9-3156): two real browsers on one show. The exhibitor starts a
 * conversation on /messages/:showId and the secretary answers from the Message Center.
 *
 * 1. The first message shows at once and no Supabase request is refused (a 406 once did).
 * 2. A secretary reply arrives on the open page with no reload, and a real `message_change`
 *    Broadcast frame came in over the exhibitor's WebSocket.
 * 3. Replies sent while the exhibitor is offline arrive after the connection comes back, again
 *    with no reload.
 * 4. Every reply carries the secretary's real name, never "Unknown".
 *
 * Isolated stack only: it writes a thread and messages, and removes them again.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const RUN = `${Date.now()}`;
const FIRST = `First question ${RUN}`;
const LIVE_REPLY = `Live reply ${RUN}`;
const OFFLINE_REPLY = `Offline reply A ${RUN}`;
const OFFLINE_REPLY_2 = `Offline reply B ${RUN}`;

test.skip(!isIsolatedTarget(), 'writes message rows; isolated stack only');
test.describe.configure({ mode: 'serial' });
test.use({ trace: 'off', video: 'off' });

async function authUserId(email: string): Promise<string> {
  const admin = getIsolatedAdminClient();
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Could not list users: ${error.message}`);
    const found = data.users.find(u => u.email?.toLowerCase() === email.toLowerCase());
    if (found) return found.id;
    if (data.users.length < 200) break;
  }
  throw new Error(`No auth user for ${email}`);
}

async function personName(authUser: string): Promise<string> {
  const { data, error } = await getIsolatedAdminClient()
    .from('people')
    .select('first_name, last_name')
    .eq('auth_user_id', authUser)
    .single();
  if (error || !data) throw new Error(`No people row: ${error?.message}`);
  const name = `${data.first_name ?? ''} ${data.last_name ?? ''}`.trim();
  if (!name) throw new Error('The secretary fixture has no name to look for');
  return name;
}

async function removeThread(exhibitorId: string) {
  const admin = getIsolatedAdminClient();
  const { data: threads } = await admin
    .from('show_message_threads')
    .select('id')
    .eq('show_id', SHOW_ID)
    .eq('participant_id', exhibitorId);
  const ids = (threads ?? []).map(t => t.id as string);
  if (ids.length === 0) return;
  await admin.from('show_messages').delete().in('thread_id', ids);
  await admin.from('show_message_threads').delete().in('id', ids);
}

/** Collects refused Supabase requests and the live Broadcast frames the page receives. */
function watch(page: Page) {
  const refused: string[] = [];
  const liveFrames: string[] = [];
  const api = process.env.VITE_SUPABASE_URL ?? '';
  page.on('response', response => {
    if (response.url().startsWith(api) && response.status() >= 400) {
      refused.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });
  page.on('websocket', socket => {
    socket.on('framereceived', frame => {
      // Broadcast pushes arrive as binary frames; control replies as text.
      const payload =
        typeof frame.payload === 'string' ? frame.payload : frame.payload.toString('utf8');
      if (payload.includes('message_change')) liveFrames.push(payload);
    });
  });
  return { refused, liveFrames };
}

async function openSecretaryThread(browser: Browser, exhibitorName: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAsSecretary(page, `/secretary/messages?showId=${SHOW_ID}`);
  await page
    .getByRole('button', { name: new RegExp(exhibitorName, 'i') })
    .first()
    .click();
  return { context, page };
}

test('exhibitor and secretary: first message, live reply, reconnect, names', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const exhibitorId = await authUserId(TEST_USERS.DEMO_EXHIBITOR.email);
  const secretaryName = await personName(await authUserId(TEST_USERS.SECRETARY.email));
  await removeThread(exhibitorId);

  const exhibitorContext = await browser.newContext();
  const exhibitor = await exhibitorContext.newPage();
  const seen = watch(exhibitor);
  let secretaryContext: Awaited<ReturnType<typeof openSecretaryThread>>['context'] | undefined;

  try {
    // 1. First message appears at once, nothing refused.
    await signInAsExhibitor(exhibitor, `/messages/${SHOW_ID}`);
    await exhibitor.getByRole('button', { name: 'Start message' }).click();
    await exhibitor.getByPlaceholder('Type a message...').fill(FIRST);
    await exhibitor.getByRole('button', { name: 'Send' }).click();
    await expect(exhibitor.getByText(FIRST)).toBeVisible();
    await expect(exhibitor.getByText(/No messages yet/)).toHaveCount(0);
    expect(seen.refused, 'refused requests after the first message').toEqual([]);

    // Secretary opens the conversation from the Message Center.
    const exhibitorLabel = (
      await getIsolatedAdminClient()
        .from('people')
        .select('first_name, last_name')
        .eq('auth_user_id', exhibitorId)
        .single()
    ).data;
    const exhibitorName = `${exhibitorLabel?.first_name ?? ''}`.trim();
    const secretary = await openSecretaryThread(browser, exhibitorName || FIRST);
    secretaryContext = secretary.context;
    await expect(secretary.page.getByText(FIRST).last()).toBeVisible();

    // 2. Live reply, no reload.
    const framesBefore = seen.liveFrames.length;
    await secretary.page.getByPlaceholder('Type a message...').fill(LIVE_REPLY);
    await secretary.page.getByRole('button', { name: 'Send' }).click();
    await expect(exhibitor.getByText(LIVE_REPLY)).toBeVisible({ timeout: 20_000 });
    expect(seen.liveFrames.length, 'message_change frames received live').toBeGreaterThan(
      framesBefore
    );

    // 4. The reply is named, not "Unknown".
    const liveBubble = exhibitor.locator('[data-own-message="false"]', { hasText: LIVE_REPLY });
    await expect(liveBubble).toContainText(secretaryName);
    await expect(liveBubble).not.toContainText('Unknown');

    // 3. Replies sent while the exhibitor is offline arrive after reconnecting, no reload.
    await exhibitorContext.setOffline(true);
    await exhibitor.evaluate(() => window.dispatchEvent(new Event('offline')));
    await secretary.page.getByPlaceholder('Type a message...').fill(OFFLINE_REPLY);
    await secretary.page.getByRole('button', { name: 'Send' }).click();
    await expect(secretary.page.getByText(OFFLINE_REPLY)).toBeVisible();
    await secretary.page.getByPlaceholder('Type a message...').fill(OFFLINE_REPLY_2);
    await secretary.page.getByRole('button', { name: 'Send' }).click();
    await expect(secretary.page.getByText(OFFLINE_REPLY_2)).toBeVisible();
    await expect(exhibitor.getByText(OFFLINE_REPLY)).toHaveCount(0);

    const navigations: string[] = [];
    exhibitor.on('framenavigated', frame => {
      if (frame === exhibitor.mainFrame()) navigations.push(frame.url());
    });
    await exhibitorContext.setOffline(false);
    await exhibitor.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(exhibitor.getByText(OFFLINE_REPLY)).toBeVisible({ timeout: 60_000 });
    await expect(exhibitor.getByText(OFFLINE_REPLY_2)).toBeVisible({ timeout: 30_000 });
    expect(navigations, 'the exhibitor page was not reloaded').toEqual([]);

    for (const text of [OFFLINE_REPLY, OFFLINE_REPLY_2]) {
      const bubble = exhibitor.locator('[data-own-message="false"]', { hasText: text });
      await expect(bubble).toContainText(secretaryName);
      await expect(bubble).not.toContainText('Unknown');
    }
  } finally {
    await secretaryContext?.close();
    await exhibitorContext.close();
    await removeThread(exhibitorId);
  }
});
