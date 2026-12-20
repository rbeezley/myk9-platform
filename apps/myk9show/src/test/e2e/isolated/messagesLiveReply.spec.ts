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
  const { data: threads, error } = await admin
    .from('show_message_threads')
    .select('id')
    .eq('show_id', SHOW_ID)
    .eq('participant_id', exhibitorId);
  if (error) throw new Error(`Could not read the spec thread: ${error.message}`);
  const ids = (threads ?? []).map(t => t.id as string);
  if (ids.length === 0) return;
  const messages = await admin.from('show_messages').delete().in('thread_id', ids);
  if (messages.error) throw new Error(`Could not delete messages: ${messages.error.message}`);
  const removed = await admin.from('show_message_threads').delete().in('id', ids);
  if (removed.error) throw new Error(`Could not delete the thread: ${removed.error.message}`);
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

/** Types a message and waits until the server has stored it, so nothing is still in flight afterwards. */
async function sendAndWait(page: Page, text: string) {
  const stored = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      response.url().includes('/rest/v1/show_messages') &&
      response.ok()
  );
  await page.getByPlaceholder('Type a message...').fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
  await stored;
}

async function messageId(body: string): Promise<string> {
  const { data, error } = await getIsolatedAdminClient()
    .from('show_messages')
    .select('id')
    .eq('body', body)
    .single();
  if (error || !data) throw new Error(`Message not stored: ${error?.message}`);
  return data.id as string;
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
  test.skip(
    test.info().project.name !== 'chromium',
    'one project: the spec owns one shared thread'
  );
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
    await sendAndWait(exhibitor, FIRST);
    await expect(exhibitor.getByText(FIRST)).toBeVisible();
    await expect(exhibitor.getByText(/No messages yet/)).toHaveCount(0);
    await exhibitor.waitForLoadState('networkidle');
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
    await sendAndWait(secretary.page, LIVE_REPLY);
    await expect(exhibitor.getByText(LIVE_REPLY)).toBeVisible({ timeout: 20_000 });
    // The INSERT broadcast for this very reply, not a read-receipt update sharing the event name.
    const liveReplyId = await messageId(LIVE_REPLY);
    await expect
      .poll(() => seen.liveFrames.some(f => f.includes('"INSERT"') && f.includes(liveReplyId)), {
        message: 'message_change INSERT frame for the live reply',
        timeout: 10_000,
      })
      .toBe(true);

    // 4. The reply is named, not "Unknown".
    const liveBubble = exhibitor.locator('[data-own-message="false"]', { hasText: LIVE_REPLY });
    await expect(liveBubble).toContainText(secretaryName);
    await expect(liveBubble).not.toContainText('Unknown');

    // 3. Replies sent while the exhibitor is offline arrive after reconnecting, no reload.
    await exhibitorContext.setOffline(true);
    await exhibitor.evaluate(() => window.dispatchEvent(new Event('offline')));
    await sendAndWait(secretary.page, OFFLINE_REPLY);
    await expect(secretary.page.getByText(OFFLINE_REPLY)).toBeVisible();
    await sendAndWait(secretary.page, OFFLINE_REPLY_2);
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
    expect(seen.refused, 'refused requests over the whole run').toEqual([]);
  } finally {
    await removeThread(exhibitorId);
    await secretaryContext?.close();
    await exhibitorContext.close();
  }
});
