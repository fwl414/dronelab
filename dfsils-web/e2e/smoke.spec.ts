import { expect, test, type Page } from '@playwright/test';

const USER_KEY = 'dfsils.userId';

// Collect uncaught browser errors from the default page, including the original smoke tests.
const pageErrors = new WeakMap<Page, string[]>();
function monitorPageErrors(page: Page) {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
}

test.beforeEach(({ page }) => monitorPageErrors(page));
test.afterEach(({ page }) => {
  expect(pageErrors.get(page), 'uncaught browser errors').toEqual([]);
});

test.describe('DFSILS 核心链路', () => {
  test('首次访问自动注册并连上后端', async ({ page }) => {
    await page.goto('/');

    // 后端在线时不应出现降级提示条
    await expect(page.getByText('后端服务未连接')).toHaveCount(0);

    // 自动注册成功后会写入本地用户 ID
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), USER_KEY), { timeout: 15_000 })
      .toMatch(/^u_[0-9a-f]{8}$/);

    await expect(page.getByRole('link', { name: '3D 实验室', exact: true })).toBeVisible();
  });

  test('实验室点击部件打开知识抽屉', async ({ page }) => {
    await page.goto('/lab');
    await expect(page.getByText('场景部件')).toBeVisible();

    // 右侧图例可作为 3D 点击的等价入口
    await page.getByRole('button', { name: /prop_fr/ }).click();
    await expect(page.getByRole('heading', { name: '前右螺旋桨（CCW）' })).toBeVisible();
    await expect(page.getByRole('button', { name: '关闭' })).toBeVisible();
  });

  test('悬浮 AI 导师提问返回知识库摘录', async ({ page }) => {
    await page.goto('/');
    // 等自动注册完成，保证提问带上用户 ID
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), USER_KEY), { timeout: 15_000 })
      .not.toBeNull();

    await page.getByRole('button', { name: 'AI 导师' }).click();
    const panel = page.getByRole('dialog', { name: 'AI 导师' });
    await expect(panel).toBeVisible();

    await panel.locator('#mentor-question').fill('串口 UART 接线为什么必须交叉？');
    await panel.getByRole('button', { name: '提问' }).click();

    await expect(panel.getByText('你的问题')).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByText(/^知识库原文摘录$|^模型作答（基于知识库片段）$/)).toBeVisible();
  });
});

interface Participant {
  user_id: string;
  username: string;
  connected: boolean;
}

interface RankingRow {
  user_id: string;
  username: string;
  rank: number;
  score: number;
  correct_count: number;
  total_ms: number;
}

interface AnswerResult {
  index: number;
  selected_index: number;
  correct: boolean;
  gain: number;
  score: number;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

/** Passive observations only: no fake responses, auth/storage injection or synthetic WS messages. */
function observeRoom(page: Page) {
  const observed = {
    authRequests: [] as string[],
    registrations: 0,
    sockets: 0,
    participants: [] as Participant[],
    answers: [] as AnswerResult[],
    ranking: [] as RankingRow[],
    lastSocketClosed: false,
  };
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/auth/')) observed.authRequests.push(path);
    if (path === '/api/users' && request.method() === 'POST') observed.registrations++;
  });
  page.on('websocket', (socket) => {
    // Ignore Vite HMR; never record the room socket URL, which contains a token.
    if (!/^\/api\/rooms\/[^/]+\/ws$/.test(new URL(socket.url()).pathname)) return;
    const socketIndex = ++observed.sockets;
    observed.lastSocketClosed = false;
    socket.on('close', () => {
      if (socketIndex === observed.sockets) observed.lastSocketClosed = true;
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'state') observed.participants = message.room.participants;
      if (message.type === 'answer_result') observed.answers.push(message);
      if (message.type === 'finished') observed.ranking = message.ranking;
    });
  });
  return observed;
}

async function expectConnectedPlayers(page: Page, observed: ReturnType<typeof observeRoom>) {
  await expect(page.getByRole('status').filter({ hasText: '实时通道已连接' })).toBeVisible();
  await expect.poll(() => observed.participants.filter((player) => player.connected).length).toBe(2);
  const participants = page.getByRole('complementary').filter({
    has: page.getByRole('heading', { name: '参与者', exact: true }),
  });
  await expect(participants.getByRole('listitem')).toHaveCount(2);
  for (const player of observed.participants) {
    await expect(participants.getByText(player.username, { exact: false })).toBeVisible();
  }
  await expect(page.getByText('无法进入房间', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '重试', exact: true })).toHaveCount(0);
}

async function expectRanking(page: Page, ranking: RankingRow[], ownId?: string) {
  const results = page.locator('section').filter({
    has: page.getByRole('heading', { name: '对局结束', exact: true }),
  });
  await expect(results).toBeVisible();
  const rows = results.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  for (const [index, player] of ranking.entries()) {
    const row = rows.nth(index);
    await expect(row.getByText(player.username, { exact: false })).toBeVisible();
    await expect(row.locator(':scope > span').first()).toHaveText(String(player.rank));
    await expect(row.locator(':scope > span').last()).toHaveText(String(player.score));
    await expect(row).toContainText(`答对 ${player.correct_count} 题 · 累计 ${(player.total_ms / 1000).toFixed(1)}s`);
  }
  const ownRow = ranking.find((row) => row.user_id === ownId);
  if (ownRow) {
    await expect(results.getByText(`你的名次：第 ${ownRow.rank} 名 · ${ownRow.score} 分`)).toBeVisible();
  } else {
    await expect(results.getByText(/你的名次/)).toHaveCount(0);
  }
}

test.describe('实时房间邀请回归（真实后端）', () => {
  test('新访客等待注册后自动入房、同账号刷新重连、双方答完三题且新访客只读结算', async ({ page, browser }) => {
    test.setTimeout(90_000);
    const host = observeRoom(page);
    // newContext does not inherit host cookies, localStorage or auth state.
    const guestContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const visitorContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const guest = await guestContext.newPage();
    const visitor = await visitorContext.newPage();
    monitorPageErrors(guest);
    monitorPageErrors(visitor);
    const guestRoom = observeRoom(guest);
    const visitorRoom = observeRoom(visitor);
    const registrationStarted = deferred();
    const releaseRegistration = deferred();

    await guestContext.route('**/api/users', async (route) => {
      if (route.request().method() === 'POST') {
        registrationStarted.resolve();
        await releaseRegistration.promise;
      }
      // The held request must still reach the real isolated backend.
      await route.continue();
    });

    try {
      await page.goto('/community');
      await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), USER_KEY)).toMatch(/^u_[0-9a-f]{8}$/);
      await expect.poll(() => host.authRequests.length).toBeGreaterThan(0);
      await page.getByLabel('不足时混入内置题库').check();
      await page.getByRole('combobox', { name: '题目数', exact: true }).selectOption('3');
      await page.getByRole('combobox', { name: '每题秒数', exact: true }).selectOption('60');
      const created = page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/api/rooms' && response.request().method() === 'POST');
      await page.getByRole('button', { name: '建房', exact: true }).click();
      const createdResponse = await created;
      expect(createdResponse.ok()).toBe(true);
      expect(await createdResponse.json()).toMatchObject({ question_count: 3, question_source: 'MIXED' });
      await expect(page).toHaveURL(/\/rooms\/[^/]+$/);
      await expect(page.getByRole('button', { name: '开始对局', exact: true })).toBeEnabled();
      const invitation = page.url();
      const hostId = await page.evaluate((key) => localStorage.getItem(key), USER_KEY);

      await guest.goto(invitation);
      await registrationStarted.promise;
      // This is the original race window: Room is mounted but ensureUser is still pending.
      await expect(guest.getByText('正在初始化学习者账号…', { exact: true })).toBeVisible();
      expect(await guest.evaluate((key) => localStorage.getItem(key), USER_KEY)).toBeNull();
      await expect(guest.getByText('无法进入房间', { exact: true })).toHaveCount(0);
      await expect(guest.getByRole('button', { name: '重试', exact: true })).toHaveCount(0);
      expect(guestRoom.authRequests).toEqual([]);
      expect(guestRoom.sockets).toBe(0);
      expect(host.participants).toHaveLength(1);
      expect(guestRoom.registrations).toBe(1);

      const registered = guest.waitForResponse((response) =>
        new URL(response.url()).pathname === '/api/users' && response.request().method() === 'POST');
      releaseRegistration.resolve();
      expect((await registered).ok()).toBe(true);
      // No Retry, pre-navigation to home or other UI action may rescue the invitation.
      await expectConnectedPlayers(guest, guestRoom);
      await expectConnectedPlayers(page, host);
      expect(guestRoom.authRequests).toContain('/api/auth/claim');
      const guestId = await guest.evaluate((key) => localStorage.getItem(key), USER_KEY);
      expect(guestId).toMatch(/^u_[0-9a-f]{8}$/);
      expect(guestId).not.toBe(hostId);

      const socketCount = guestRoom.sockets;
      await guest.reload();
      await expect.poll(() => guestRoom.sockets).toBeGreaterThan(socketCount);
      await expectConnectedPlayers(guest, guestRoom);
      await expectConnectedPlayers(page, host);
      expect(await guest.evaluate((key) => localStorage.getItem(key), USER_KEY)).toBe(guestId);
      expect(guestRoom.registrations).toBe(1);
      expect(host.participants.map((player) => player.user_id).sort()).toEqual([hostId, guestId].sort());

      await page.getByRole('button', { name: '开始对局', exact: true }).click();
      for (let index = 0; index < 3; index++) {
        for (const player of [page, guest]) {
          await expect(player.getByText(`第 ${index + 1} / 3 题`, { exact: true })).toBeVisible();
        }
        // Correctness is deliberately not tied to the randomly selected builtin questions.
        await page.getByRole('button', { name: /^A\s/ }).click();
        await expect.poll(() => host.answers.length).toBe(index + 1);
        await guest.getByRole('button', { name: /^A\s/ }).click();
        await expect.poll(() => guestRoom.answers.length).toBe(index + 1);
      }
      await expect.poll(() => host.ranking.length).toBe(2);
      await expect.poll(() => guestRoom.ranking).toEqual(host.ranking);
      for (const [observed, userId] of [[host, hostId], [guestRoom, guestId]] as const) {
        expect(observed.answers.map((answer) => answer.index)).toEqual([0, 1, 2]);
        expect(observed.answers.map((answer) => answer.selected_index)).toEqual([0, 0, 0]);
        expect(host.ranking.find((row) => row.user_id === userId)).toMatchObject({
          correct_count: observed.answers.filter((answer) => answer.correct).length,
          score: observed.answers.reduce((score, answer) => score + answer.gain, 0),
        });
      }
      await expectRanking(page, host.ranking, hostId!);
      await expectRanking(guest, host.ranking, guestId!);

      await visitor.goto(invitation);
      await expectRanking(visitor, host.ranking);
      expect(visitorRoom.registrations).toBe(1);
      expect(visitorRoom.authRequests).toContain('/api/auth/claim');
      expect(visitorRoom.sockets, 'finished invitations must not open a room WebSocket').toBe(0);
      await expect(visitor.getByText('无法进入房间', { exact: true })).toHaveCount(0);
      await expect(visitor.getByRole('button', { name: '重试', exact: true })).toHaveCount(0);

      await expect.poll(() => host.lastSocketClosed).toBe(true);
      await expect.poll(() => guestRoom.lastSocketClosed).toBe(true);
      for (const player of [page, guest]) {
        await expect(player.getByRole('button', { name: '重新连接', exact: true })).toHaveCount(0);
        await expect(player.getByText(/连接异常|网络连接已断开/)).toHaveCount(0);
      }
    } finally {
      releaseRegistration.resolve();
      await guestContext.unrouteAll({ behavior: 'wait' });
      expect.soft(pageErrors.get(guest), 'guest runtime pageerrors').toEqual([]);
      expect.soft(pageErrors.get(visitor), 'finished invitation runtime pageerrors').toEqual([]);
      await guestContext.close();
      await visitorContext.close();
    }
  });

  test('新访客打开无效邀请显示真实 404，重试不重复注册或连接房间', async ({ page }) => {
    const observed = observeRoom(page);
    const missingPath = `/api/rooms/missing-e2e-${Date.now()}`;
    const missingRoom = () => page.waitForResponse((response) => new URL(response.url()).pathname === missingPath);
    const firstResponse = missingRoom();
    await page.goto(missingPath.replace('/api', ''));
    expect((await firstResponse).status()).toBe(404);
    await expect(page.getByText('无法进入房间', { exact: true })).toBeVisible();
    await expect(page.getByText('学习者账号尚未就绪', { exact: false })).toHaveCount(0);
    const userId = await page.evaluate((key) => localStorage.getItem(key), USER_KEY);
    expect(userId).toMatch(/^u_[0-9a-f]{8}$/);
    const retried = missingRoom();
    await page.getByRole('button', { name: '重试', exact: true }).click();
    expect((await retried).status()).toBe(404);
    await expect(page.getByText('无法进入房间', { exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), USER_KEY)).toBe(userId);
    expect(observed.registrations).toBe(1);
    expect(observed.sockets).toBe(0);
    await page.getByRole('link', { name: '返回社区广场', exact: true }).click();
    await expect(page.getByRole('heading', { name: '社区广场', level: 2, exact: true })).toBeVisible();
  });
});
