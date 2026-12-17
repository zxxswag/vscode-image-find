import { _electron as electron } from 'playwright-core';
import { mkdtemp, mkdir, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const code = process.env.VSCODE_EXECUTABLE_PATH;
if (!code) throw Error('Set VSCODE_EXECUTABLE_PATH to the VS Code desktop executable');
const dir = await mkdtemp(path.join(root, '.test-editor-'));
const user = path.join(dir, 'user');
const workspace = path.join(dir, 'workspace');
await mkdir(workspace);
const file = path.join(workspace, '搜索样例.png');
await writeFile(path.join(workspace, 'test.txt'), 'DATA');
await copyFile(path.join(root, 'tests/fixtures/sample.png'), file);
await mkdir(path.join(user, 'User'), { recursive: true });
await writeFile(path.join(user, 'User/settings.json'), JSON.stringify({
  'workbench.startupEditor': 'none', 'workbench.tips.enabled': false,
  'update.mode': 'none', 'extensions.autoUpdate': false, 'telemetry.telemetryLevel': 'off',
  'chat.disableAIFeatures': true,
}));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const args = ['--disable-gpu', '--disable-updates', '--skip-welcome', '--skip-release-notes',
  '--disable-telemetry', '--disable-workspace-trust',
  '--user-data-dir=' + user, '--extensions-dir=' + (process.env.IMAGE_FIND_EXTENSIONS || path.join(dir, 'extensions')),
  ...(process.env.IMAGE_FIND_EXTENSIONS ? [] : ['--extensionDevelopmentPath=' + root]), workspace];
console.log('Test profile', dir);
const app = await electron.launch({ executablePath: code, args, env, timeout: 30000 });
let page;
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
try {
  page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => console.log('Page error', error.message.slice(0, 200)));
  page.on('console', msg => {
    if (msg.type() === 'error' || /Image Find/.test(msg.text())) console.log(msg.text().slice(0, 300));
  });
  await page.locator('.monaco-workbench').waitFor();
  // The first launch of a fresh profile finishes registering editors after Explorer appears.
  await page.waitForTimeout(3500);
  await page.locator('.explorer-viewlet').getByText('搜索样例.png', { exact: true }).dblclick();
  const view = page.frameLocator('iframe.webview').frameLocator('iframe#active-frame');
  const query = view.locator('#query');
  const count = view.locator('#count');
  const active = view.locator('#marks .current rect').first();
  const expectCount = async text => {
    await view.locator('#count').filter({ hasText: text }).waitFor();
    assert.equal(await count.textContent(), text);
  };
  await view.locator('#stage').waitFor();
  const keep = page.getByText('Keep Image Find', { exact: false }).first();
  if (await keep.isVisible()) await keep.click();
  const initialZoom = await view.locator('#zoom').innerText();
  await view.locator('#stage').evaluate(() => {
    window.recognitions = 0;
    window.addEventListener('message', ({ data }) => {
      if (data.type === 'words') window.recognitions++;
    });
  });
  console.log('Loaded image with default editor');
  assert.equal(await query.isVisible(), false);
  await page.keyboard.press(modifier + '+f');
  await query.waitFor();
  assert.ok(await query.evaluate(t => document.activeElement === t));
  await page.keyboard.type('DATA');
  await expectCount('1/4');
  assert.equal(await view.locator('#marks g').count(), 4);
  const width = Number(await active.getAttribute('width'));
  assert.ok(width > 55 && width < 85, 'substring highlight width: ' + width);
  const x = Number(await active.getAttribute('x'));
  await page.keyboard.press('Enter');
  await expectCount('2/4');
  assert.ok(Number(await active.getAttribute('x')) > x);
  await page.screenshot({ path: path.join(dir, 'preview.png') });
  await page.keyboard.press('Shift+Enter');
  await expectCount('1/4');
  await page.keyboard.press('Shift+F3');
  await expectCount('4/4');
  await page.keyboard.press('F3');
  await expectCount('1/4');
  await view.locator('#whole').click();
  await expectCount('无结果');
  await view.locator('#whole').click();
  await query.fill('data');
  await expectCount('1/4');
  await view.locator('#case').click();
  await expectCount('无结果');
  await view.locator('#case').click();
  await query.fill('图片文字');
  await expectCount('1/1');
  await query.fill('找');
  await view.locator('#marks .current rect[width]').waitFor();
  assert.ok(Number(await active.getAttribute('width')) < 40);
  await query.fill('_');
  await expectCount('1/6');
  await query.fill('USB_DATA');
  await expectCount('1/2');
  const prefixes = await view.locator('#marks rect').evaluateAll(nodes =>
    nodes.map(n => n.width.baseVal.value));
  assert.equal(prefixes.length, 2);
  assert.ok(prefixes.every(w => w > 125 && w < 155), 'highlight must stop before the numeric suffix');
  await page.keyboard.press('Shift+Enter');
  await expectCount('2/2');
  await query.fill('USB DATA');
  await expectCount('无结果');
  await query.fill('USB_DATA_02');
  await expectCount('1/1');
  assert.ok(Number(await active.getAttribute('x')) > 350);
  await query.fill('USB_DATA_01\nUSB_DATA_02');
  await view.locator('#marks .current rect').nth(1).waitFor();
  assert.equal(await view.locator('#marks .current rect').count(), 2);
  await view.locator('#regex').click();
  await query.fill('[');
  await view.locator('#detail').filter({ hasText: '正则表达式无效' }).waitFor();
  await query.fill('DATA_\\d+');
  await expectCount('1/2');
  await view.locator('#next').click();
  await expectCount('2/2');
  await view.locator('#prev').click();
  await expectCount('1/2');
  await view.locator('#plus').click();
  const manualZoom = await view.locator('#zoom').innerText();
  await view.locator('#next').click();
  assert.equal(await view.locator('#zoom').innerText(), manualZoom);
  assert.notEqual(initialZoom, manualZoom);
  await page.keyboard.press('Escape');
  await query.waitFor({ state: 'hidden' });
  assert.equal(await view.locator('#zoom').innerText(), initialZoom);
  assert.equal(await view.locator('#marks g').count(), 0);
  await page.keyboard.press(modifier + '+f');
  await expectCount('1/2');
  assert.equal(await view.locator('#stage').evaluate(() => window.recognitions), 1);
  // Replace the open image. Put a word at the tile seam on a dark background.
  const long = await view.locator('#stage').evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 680;
    canvas.height = 4200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#202020';
    ctx.fillRect(0, 0, 680, 4200);
    ctx.font = '32px sans-serif';
    ctx.fillStyle = 'white';
    for (const y of [90, 2110, 4140]) ctx.fillText('SEARCH TEXT', 95, y);
    return canvas.toDataURL().split(',')[1];
  });
  await view.locator('#regex').click();
  await query.fill('SEARCH');
  await expectCount('无结果');
  await writeFile(file, Buffer.from(long, 'base64'));
  await expectCount('1/3');
  assert.equal(await view.locator('#stage').evaluate(() => window.recognitions), 3);
  const firstMatch = await active.boundingBox();
  assert.ok(firstMatch.height > 15, 'small matches zoom in');
  await page.keyboard.press('ArrowUp');
  await expectCount('3/3');
  const lastMatch = await active.boundingBox();
  assert.ok(Math.abs(firstMatch.y - lastMatch.y) < 5, 'last and first both centred');
  await page.keyboard.press('Escape');
  await query.waitFor({ state: 'hidden' });
  assert.ok(parseFloat(await view.locator('#zoom').innerText()) < 40);
  console.log('Cache invalidation, overlapping tiles, dark screenshot and automatic zoom tested');
  await writeFile(file, 'invalid png');
  await view.locator('#loading').filter({ hasText: '无法打开图片' }).waitFor();
  await page.keyboard.press(modifier + '+f');
  await view.locator('#retry').waitFor();
  await copyFile(path.join(root, 'tests/fixtures/sample.png'), file);
  await view.locator('#stage').waitFor();
  await query.fill('DATA');
  await expectCount('1/4');
  await page.keyboard.press('Escape');
  console.log('Corrupt image and recovery tested');
  await page.locator('.explorer-viewlet').getByText('test.txt', { exact: true }).dblclick();
  await page.keyboard.press(modifier + '+f');
  await page.locator('.monaco-editor .find-widget.visible').first().waitFor();
  console.log('Search, navigation, Chinese, regex, zoom and keyboard tested');
} catch (error) {
  if (page) {
    console.log(page.frames().map(f => f.url().slice(0, 100)));
    for (const f of page.frames()) {
      console.log((await f.locator('body').innerText({ timeout: 1000 }).catch(() => '')).slice(0, 350));
    }
    await page.screenshot({ path: path.join(dir, 'failure.png') }).catch(() => {});
  }
  throw error;
} finally {
  await app.close();
}
