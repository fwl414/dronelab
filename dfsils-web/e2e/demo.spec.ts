import { expect, test as base, type Locator, type Page } from '@playwright/test';

interface RuntimeObservations {
  pageErrors: string[];
  backendRequests: string[];
  externalDataRequests: string[];
  webSockets: string[];
}

// 只观察原生浏览器行为；不 mock API、不替换 fetch/WebSocket、不注入业务状态。
const test = base.extend<{ runtime: RuntimeObservations }>({
  runtime: [async ({ page, baseURL }, use, testInfo) => {
    const observations: RuntimeObservations = {
      pageErrors: [], backendRequests: [], externalDataRequests: [], webSockets: [],
    };
    page.on('pageerror', (error) => observations.pageErrors.push(error.message));
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (/^\/(?:api(?:\/|$)|health(?:\/|$))/.test(url.pathname)) {
        observations.backendRequests.push(`${request.method()} ${request.url()}`);
      }
      if (['fetch', 'xhr', 'eventsource'].includes(request.resourceType()) &&
          url.origin !== new URL(baseURL!).origin) {
        observations.externalDataRequests.push(`${request.method()} ${request.url()}`);
      }
    });
    page.on('websocket', (socket) => observations.webSockets.push(socket.url()));

    await use(observations);

    await testInfo.attach('runtime-observations', {
      body: JSON.stringify(observations, null, 2),
      contentType: 'application/json',
    });
    expect.soft(observations.pageErrors, '黄金路径不得出现 pageerror').toEqual([]);
    expect.soft(observations.backendRequests, '静态演示不得发出原生后端请求（含导师 SSE）').toEqual([]);
    expect.soft(observations.externalDataRequests, '静态演示不得调用外部数据/大模型服务').toEqual([]);
    expect.soft(observations.webSockets, '静态演示不得建立 WebSocket').toEqual([]);
    await expect.soft(page.getByText('页面渲染出错', { exact: true })).toHaveCount(0);
    if (testInfo.errors.length === 0 && /手机|学习闭环/.test(testInfo.title)) {
      const screenshot = testInfo.outputPath('verified.png');
      await page.screenshot({ path: screenshot, fullPage: true });
      await testInfo.attach('verified-browser', { path: screenshot, contentType: 'image/png' });
    }
  }, { auto: true }],
});

async function openDemo(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('note', { name: '静态演示模式' })).toBeVisible();
}

async function expectWireOpacity(wires: Locator, opacity: string) {
  await expect.poll(() => wires.evaluateAll((elements) =>
    [...new Set(elements.map((wire) => wire.parentElement?.getAttribute('opacity')))],
  )).toEqual([opacity]);
}

test.describe('静态生产演示黄金路径', () => {
  test('首屏不加载数据流模块，导航后才请求对应代码', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname);
    });
    await openDemo(page, '/');
    await expect(page.getByRole('heading', { name: /选择你的航线/ })).toBeVisible();
    await expect(page.getByText('静态演示进度（未同步云端）')).toBeVisible();
    await expect(page.getByText('已与账号进度同步')).toHaveCount(0);
    const link = page.getByRole('link', { name: '数据流', exact: true });
    await expect(link).toBeVisible();
    expect(scripts.some((path) => /\/DataFlow-[^/]+\.js$/.test(path))).toBe(false);
    expect(scripts.some((path) => /\/(?:DroneModel|Mapping)-[^/]+\.js$/.test(path))).toBe(false);

    await link.click();
    await expect(page.getByRole('heading', { name: '数据流可视化', exact: true })).toBeVisible();
    expect(scripts.some((path) => /\/DataFlow-[^/]+\.js$/.test(path))).toBe(true);
  });

  test('教程命名导出支持直接访问、刷新和返回目录', async ({ page }) => {
    await openDemo(page, '/tutorials/qgc');
    const heading = page.getByRole('heading', { name: 'QGroundControl 地面站', level: 2, exact: true });
    await expect(heading).toBeVisible();
    await page.reload();
    await expect(heading).toBeVisible();
    await page.getByRole('link', { name: '教程中心', exact: true }).last().click();
    await expect(page).toHaveURL(/\/tutorials$/);
    await expect(page.getByRole('heading', { name: '教程中心', level: 2, exact: true })).toBeVisible();
  });

  for (const width of [320, 390]) {
    test(`手机 ${width}px 导航收起、键盘关闭与接线工具可达`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openDemo(page, '/sandbox');
      const trigger = page.getByRole('button', { name: '打开导航菜单', exact: true });
      const navigation = page.getByRole('dialog', { name: '导航菜单', exact: true });
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeHidden();
      expect((await page.locator('main').boundingBox())!.width).toBe(width);

      await trigger.click();
      await expect(navigation).toBeVisible();
      await expect(navigation.getByRole('button', { name: '关闭导航菜单', exact: true })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      expect(await navigation.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(navigation).toBeHidden();
      await expect(trigger).toBeFocused();

      await trigger.click();
      await page.mouse.click(width - 4, 70);
      await expect(navigation).toBeHidden();
      await trigger.click();
      await navigation.getByRole('link', { name: '知识库', exact: true }).click();
      await expect(navigation).toBeHidden();
      await expect(page.getByRole('heading', { name: '知识库', level: 2, exact: true })).toBeVisible();
      await trigger.click();
      await navigation.getByRole('link', { name: '接线模拟器', exact: true }).click();
      await expect(navigation).toBeHidden();
      await trigger.click();
      await page.setViewportSize({ width: 1024, height: 844 });
      await expect(navigation).toHaveCount(0);
      await expect(page.getByRole('link', { name: '接线模拟器', exact: true })).toBeFocused();
      await page.setViewportSize({ width, height: 844 });
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeHidden();
      await expect(page.getByRole('complementary', { name: '配件库', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: '显示配件库', exact: true }).click();
      await expect(page.getByRole('complementary', { name: '配件库', exact: true })).toBeVisible();
      await page.getByRole('button', { name: '隐藏配件库', exact: true }).click();

      for (const control of [
        page.getByRole('switch', { name: '只看错线', exact: true }),
        page.getByRole('button', { name: '检查接线', exact: true }),
        page.getByRole('button', { name: '文件', exact: true }),
      ]) {
        await expect(control).toBeInViewport();
        const box = await control.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      }
      await page.getByRole('button', { name: '文件', exact: true }).click();
      await page.getByRole('menuitem', { name: '加载 教学四旋翼 F450 示例', exact: true }).click();
      await expect(page.getByTestId('sim-wire')).toHaveCount(37);
      await page.getByRole('button', { name: '检查接线', exact: true }).click();
      const report = page.getByRole('dialog', { name: '接线检查结果', exact: true });
      await expect(report.getByText('已通过所列检查', { exact: true })).toBeVisible();
      const box = await report.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await report.getByRole('button', { name: '关闭检查结果', exact: true }).click();
      await page.getByRole('switch', { name: '只看错线', exact: true }).click();
      await expectWireOpacity(page.getByTestId('sim-wire'), '0.12');
      await page.getByRole('switch', { name: '只看错线', exact: true }).click();
      await page.getByRole('button', { name: '适应画布', exact: true }).click();
      await expect(page.getByTestId('part-fc')).toBeInViewport();
    });
  }

  for (const width of [1440, 390]) {
    test(`学习闭环 ${width}px：诊断、知识、重试练习与真实改线复查`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await openDemo(page, '/sandbox');
      await page.getByRole('button', { name: '文件', exact: true }).click();
      await page.getByRole('menuitem', { name: '加载 教学四旋翼 F450 示例', exact: true }).click();
      const wires = page.getByTestId('sim-wire');
      await expect(wires).toHaveCount(37);
      await page.getByTestId('pad-fc-bat').click();
      await page.getByTestId('pad-fc-gnd').click();
      await expect(wires).toHaveCount(38);
      await page.getByRole('button', { name: '检查接线', exact: true }).click();
      const report = page.getByRole('dialog', { name: '接线检查结果', exact: true });
      await expect(report.getByText('发现 2 项问题', { exact: true })).toBeVisible();
      await report.getByRole('button', { name: '学习与练习：电源正负极', exact: true }).click();
      await expect(report.getByText('本地练习，不计入云端成绩', { exact: true })).toBeVisible();
      await report.getByRole('button', { name: '阅读相关知识', exact: true }).click();
      const knowledge = page.getByRole('complementary').filter({
        has: page.getByRole('heading', { name: '锂电池选型、放电与存储', exact: true }),
      });
      await expect(knowledge).toBeVisible();
      await expect.poll(() => knowledge.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return [0.25, 0.5, 0.75].every((x) =>
          [0.1, 0.2, 0.3, 0.5, 0.7, 0.9].every((y) => element.contains(
            document.elementFromPoint(bounds.x + bounds.width * x, bounds.y + bounds.height * y),
          )),
        );
      }), { timeout: 3000 }).toBe(true);
      await expect(page).toHaveURL(/\/sandbox$/);
      await expect(wires).toHaveCount(38);
      await knowledge.getByRole('button', { name: '关闭', exact: true }).click();
      await expect(knowledge).toHaveCount(0);

      await report.getByRole('button', { name: '保持通电，换一根更粗的线', exact: true }).click();
      await expect(report.getByRole('status')).toContainText('还不正确，请再试一次。');
      await expect(report.getByRole('status')).toContainText('继续通电可能损坏电池和板卡');
      await report.getByRole('button', { name: '再试一次', exact: true }).click();
      await expect(report.getByRole('status')).toHaveCount(0);
      await report.getByRole('button', { name: '先断电，再拆除短路线并核对极性', exact: true }).click();
      await expect(report.getByRole('status')).toContainText('回答正确。');
      await expect(report.getByRole('status')).toContainText('练习作答不会修复接线');
      await expect(wires).toHaveCount(38);
      await report.getByRole('button', { name: '重新检查', exact: true }).click();
      await expect(report.getByText('发现 2 项问题', { exact: true })).toBeVisible();
      await expect(report.getByRole('status')).toHaveCount(0);
      await expect(report.getByText('已通过所列检查', { exact: true })).toHaveCount(0);
      await report.getByRole('button', { name: '返回画布修改', exact: true }).click();
      await expect(report).toHaveCount(0);
      await expect(wires).toHaveCount(38);
      await page.getByRole('button', { name: '撤销上一步', exact: true }).click();
      await expect(wires).toHaveCount(37);
      await page.getByRole('button', { name: '检查接线', exact: true }).click();
      await expect(report.getByText('已通过所列检查', { exact: true })).toBeVisible();
      await expect(report.getByText('已通过本模拟器所列规则检查，不代表实机上电安全认证。', { exact: true })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  }

  test('/report 学习成果报告正常展示空统计，无崩溃', async ({ page }) => {
    await openDemo(page, '/report');
    await expect(page.getByRole('heading', { name: '学习成果报告' })).toBeVisible();
    // 等统计真正完成，不能仅以标题出现判定页面未崩溃。
    await expect(page.getByText('0 次已评分 · 最高 —', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '路线通关进度' })).toBeVisible();
    await expect(page.getByText('暂无面试薄弱点；完成模拟面试后会按得分聚合。')).toBeVisible();
    await page.getByRole('link', { name: '面试历史', exact: true }).click();
    await expect(page).toHaveURL(/\/interview\/history$/);
    await expect(page.getByText('还没有面试记录。', { exact: true })).toBeVisible();
  });

  test('/interview/history 可直接访问，空历史与统计无崩溃', async ({ page }) => {
    await openDemo(page, '/interview/history');
    await expect(page.getByRole('heading', { name: '面试历史与统计' })).toBeVisible();
    await expect(page.getByText('还没有面试记录。', { exact: true })).toBeVisible();
    await expect(page.getByText('暂无评分数据。', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '反复出现的薄弱点' })).toBeVisible();
    await expect(page.getByText('面试历史加载失败，请确认后端已启动')).toHaveCount(0);
  });

  test('AI 导师 UART 提问返回本地原文摘录，不调用大模型或原生 SSE', async ({ page, runtime }) => {
    await openDemo(page, '/knowledge');
    await page.getByRole('button', { name: 'AI 导师', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'AI 导师' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText('本地检索模式', { exact: true })).toBeVisible();
    const question = '串口 UART 接线为什么必须 TX 与 RX 交叉？';
    await panel.locator('#mentor-question').fill(question);
    await panel.getByRole('button', { name: '提问', exact: true }).click();

    const answer = panel.locator('article');
    await expect(answer.getByText(question, { exact: true })).toBeVisible();
    await expect(answer.getByText('知识库原文摘录', { exact: true })).toBeVisible();
    await expect(answer.getByText(/^静态演示：以下为本地知识库原文摘录，未调用大模型。/)).toBeVisible();
    await expect(answer.getByText(/^引用来源（[1-9]\d*）$/)).toBeVisible();
    await expect(answer.locator('li').filter({ hasText: /UART/i }).first()).toBeVisible();
    await expect(panel.getByText('模型作答（基于知识库片段）', { exact: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: '提问', exact: true })).toBeDisabled();
    expect(runtime.backendRequests.filter((url) => url.includes('/api/ai/mentor/ask/stream'))).toEqual([]);
    await panel.getByRole('button', { name: '关闭 AI 导师', exact: true }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '知识库', level: 2, exact: true })).toBeVisible();
  });

  test('PID 仿真随 Kp=5、扰动=12 改变曲线，清除扰动后恢复', async ({ page }) => {
    await openDemo(page, '/pidlab');
    await expect(page.getByRole('heading', { name: 'PID 调参台' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '定高悬停', exact: true })).toBeVisible();
    const kp = page.getByRole('slider', { name: 'Kp', exact: true });
    const disturbance = page.getByRole('slider', { name: '扰动强度', exact: true });
    const run = page.getByRole('button', { name: '运行仿真', exact: true });
    const curve = page.getByRole('img', { name: '阶跃响应曲线', exact: true }).locator('polyline');
    await expect(kp).toHaveValue('1.2');
    await expect(disturbance).toHaveValue('0');

    await run.click();
    await expect(curve).toHaveAttribute('points', /\d+,\d/);
    const baseline = await curve.getAttribute('points');
    expect(baseline!.trim().split(/\s+/).length).toBeGreaterThan(100);

    // 原生 range 通过键盘 End 调到上限，不通过 evaluate 篡改控件值。
    await kp.focus();
    await kp.press('End');
    await expect(kp).toHaveValue('5');
    await run.click();
    await expect(curve).not.toHaveAttribute('points', baseline!);
    const tuned = await curve.getAttribute('points');

    await disturbance.focus();
    await disturbance.press('End');
    await expect(disturbance).toHaveValue('12');
    await run.click();
    await expect(curve).not.toHaveAttribute('points', tuned!);
    const disturbed = await curve.getAttribute('points');
    expect(disturbed).not.toEqual(baseline);

    await page.getByRole('button', { name: '清除扰动', exact: true }).click();
    await expect(disturbance).toHaveValue('0');
    await expect(kp).toHaveValue('5');
    await run.click();
    await expect(curve).toHaveAttribute('points', tuned!);
    await expect(page.getByRole('button', { name: '清除扰动', exact: true })).toBeDisabled();
  });

  test('知识库搜索 UART 有真实结果，不存在词显示空结果', async ({ page }) => {
    await openDemo(page, '/knowledge');
    const search = page.getByPlaceholder('搜索知识点，如「波特率」「换相」');
    await search.fill('UART');
    const results = page.locator('section').filter({ hasText: '检索结果' });
    await expect(results.getByText(/^[1-9]\d* 条命中 · 词法检索$/)).toBeVisible();
    await expect(results.getByRole('button').filter({ hasText: /UART/i }).first()).toBeVisible();
    await expect(results.getByRole('heading').first()).toBeVisible();

    // 用单个不存在的词，避免下划线分词后的 no 等常见片段产生合法命中。
    await search.fill('zzqodernonesuch8f4c7e1b');
    await expect(results.getByText('0 条命中 · 词法检索', { exact: true })).toBeVisible();
    await expect(results.getByText('没有检索到相关知识点，试试更短的关键词。')).toBeVisible();
    await expect(results.getByRole('button')).toHaveCount(0);
    await page.getByRole('button', { name: '清空搜索', exact: true }).click();
    await expect(search).toHaveValue('');
    await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible();
  });

  test('接线只看错线开关：保留错线、淡化正常线、关闭恢复', async ({ page }) => {
    await openDemo(page, '/sandbox');
    await expect(page.getByRole('heading', { name: '接线模拟器', exact: true })).toBeVisible();
    const toggle = page.getByRole('switch', { name: '只看错线', exact: true });
    const wires = page.getByTestId('sim-wire');
    await expect(toggle).not.toBeChecked();
    await expect(wires).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(wires).toHaveCount(0);

    await page.getByRole('button', { name: '文件', exact: true }).click();
    await page.getByRole('menuitem', { name: '加载 教学四旋翼 F450 示例', exact: true }).click();
    await expect(wires).toHaveCount(37);
    await expectWireOpacity(wires, '0.12');
    await page.getByRole('button', { name: '检查接线', exact: true }).click();
    const report = page.getByRole('dialog', { name: '接线检查结果' });
    await expect(report.getByText('已通过所列检查', { exact: true })).toBeVisible();
    await report.getByRole('button', { name: '关闭检查结果', exact: true }).click();

    await page.getByRole('button', { name: 'F722 飞控 3V3', exact: true }).click();
    await page.getByRole('button', { name: 'ELRS 接收机 5V', exact: true }).click();
    const problemWires = page.locator('[data-testid="sim-wire"][data-problem="true"]');
    const normalWires = page.locator('[data-testid="sim-wire"]:not([data-problem])');
    await expect(wires).toHaveCount(38);
    await expect(problemWires).toHaveCount(1);
    await expect(normalWires).toHaveCount(37);
    await expectWireOpacity(problemWires, '1');
    await expectWireOpacity(normalWires, '0.12');

    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(wires).toHaveCount(38);
    await expectWireOpacity(wires, '1');
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expectWireOpacity(problemWires, '1');
    await expectWireOpacity(normalWires, '0.12');
    await page.getByRole('button', { name: '撤销上一步', exact: true }).click();
    await expect(wires).toHaveCount(37);
    await expect(problemWires).toHaveCount(0);
    await expectWireOpacity(wires, '0.12');
  });

  test('手机初始画布自动取景，手动缩放后不被布局变化覆盖', async ({ page }) => {
    const width = 320;
    await page.setViewportSize({ width, height: 844 });
    await openDemo(page, '/sandbox');
    const fcPad = page.getByRole('button', { name: 'F722 飞控 5V', exact: true });
    const rxPad = page.getByRole('button', { name: 'ELRS 接收机 5V', exact: true });
    const insideViewport = async (locator: Locator) => {
      const box = await locator.boundingBox();
      return Boolean(box && box.x >= 0 && box.x + box.width <= width);
    };
    await expect.poll(() => insideViewport(fcPad)).toBe(true);
    await expect.poll(() => insideViewport(rxPad)).toBe(true);

    const zoom = page.getByTestId('sim-zoom');
    const initial = await zoom.textContent();
    await page.getByRole('button', { name: '放大画布', exact: true }).click();
    const manual = await zoom.textContent();
    expect(manual).not.toBe(initial);

    for (const nextWidth of [1024, width]) {
      await page.setViewportSize({ width: nextWidth, height: 844 });
      await page.evaluate(
        () => new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
      );
      await expect(zoom).toHaveText(manual!);
    }

    // 刷新回到初始状态，确认自动取景再次生效，截图也保留有内容的画布
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => insideViewport(fcPad)).toBe(true);
    await expect.poll(() => insideViewport(rxPad)).toBe(true);
  });

  test('没有电源来源时 5V 互连不算通过，也不点亮供电指示', async ({ page }) => {
    await openDemo(page, '/sandbox');
    await expect(page.getByRole('button', { name: '检查接线', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'F722 飞控 5V', exact: true }).click();
    await page.getByRole('button', { name: 'ELRS 接收机 5V', exact: true }).click();
    await expect(page.locator('[aria-label="已供电"]')).toHaveCount(0);

    await page.getByRole('button', { name: '检查接线', exact: true }).click();
    const report = page.getByRole('dialog', { name: '接线检查结果' });
    await expect(report).toBeVisible();
    await expect(report.getByText(/电源来源/)).toBeVisible();
    await expect(report.getByText(/没有接到有效电源/)).toBeVisible();
    await expect(report.getByText(/已通过所列检查/)).toHaveCount(0);
  });

  test('静态 PID 零增益不达标，可达标参数通过并累计尝试次数', async ({ page }) => {
    await openDemo(page, '/pidlab');
    await expect(page.getByRole('heading', { name: '调参对象', exact: true })).toBeVisible();
    const setRange = async (label: string, value: string) => {
      await page.getByLabel(label, { exact: true }).evaluate((element, next) => {
        const input = element as HTMLInputElement;
        const setValue = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value',
        )!.set!;
        setValue.call(input, next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    };

    await setRange('Kp', '0');
    await setRange('Ki', '0');
    await setRange('Kd', '0');
    await page.getByRole('button', { name: '运行仿真', exact: true }).click();
    await expect(page.getByText(/^尚未达标 · 0 \/ 100 分$/)).toBeVisible();
    await expect(page.getByText(/还没有到达目标/)).toBeVisible();

    await setRange('Kp', '2.75');
    await setRange('Kd', '0.8');
    await page.getByRole('button', { name: '运行仿真', exact: true }).click();
    await expect(page.getByText(/^调参达标 · 100 \/ 100 分$/)).toBeVisible();
    await expect(page.getByText(/本次为第 2 次提交/)).toBeVisible();

    await page.getByRole('button', { name: '运行仿真', exact: true }).click();
    await expect(page.getByText(/本次为第 3 次提交/)).toBeVisible();
  });

  test('静态接线闯关记录可在复盘中心回放', async ({ page }) => {
    await openDemo(page, '/sandbox');
    await page.getByRole('button', { name: '闯关任务', exact: true }).click();
    const pairs = [
      ['fc_5v', 'rx_5v'],
      ['fc_gnd', 'rx_gnd'],
      ['fc_s1', 'rx_rx'],
      ['fc_r1', 'rx_tx'],
    ];
    for (const [left, right] of pairs) {
      await page.getByRole('button', { name: new RegExp(left) }).click();
      await page.getByRole('button', { name: new RegExp(right) }).click();
      await expect(page.getByText('本地判定：接线正确，不计入云端经验。')).toBeVisible();
    }
    await expect(page.getByText(/本关已完成。接线记录保留在本次浏览会话中/)).toBeVisible();

    await page.getByRole('link', { name: '复盘', exact: true }).click();
    await expect(page.getByRole('heading', { name: '复盘中心', level: 2, exact: true })).toBeVisible();
    await expect(page.getByText('黑匣子记录')).toBeVisible();
    await expect(page.getByText('接线正确').first()).toBeVisible();
  });

  for (const path of [
    '/webusb', '/interview', '/sitl', '/plan', '/terminal',
    '/boss', '/bugcatcher', '/mission', '/pipeline', '/rooms/demo-e2e',
  ]) {
    test(`${path} 提示后端能力限制，无后端请求/WS，仍可导航知识与接线`, async ({ page }) => {
      await openDemo(page, path);
      const gate = page.getByRole('heading', { name: '此功能需要后端支持', exact: true });
      await expect(gate).toBeVisible();
      const demoLinks = page.getByRole('navigation', { name: '可用的本机演示' });
      await demoLinks.getByRole('link', { name: '知识浏览', exact: true }).click();
      await expect(page).toHaveURL(/\/knowledge$/);
      await expect(page.getByRole('heading', { name: '知识库', level: 2, exact: true })).toBeVisible();
      await expect(page.getByPlaceholder('搜索知识点，如「波特率」「换相」')).toBeEditable();
      await expect(gate).toHaveCount(0);

      await page.goBack({ waitUntil: 'domcontentloaded' });
      await expect(gate).toBeVisible();
      await demoLinks.getByRole('link', { name: '接线练习', exact: true }).click();
      await expect(page).toHaveURL(/\/sandbox$/);
      await expect(page.getByRole('heading', { name: '接线模拟器', exact: true })).toBeVisible();
      await expect(page.getByRole('switch', { name: '只看错线', exact: true })).toBeEnabled();
      await expect(page.getByRole('button', { name: '文件', exact: true })).toBeEnabled();
      await expect(gate).toHaveCount(0);
    });
  }
});
