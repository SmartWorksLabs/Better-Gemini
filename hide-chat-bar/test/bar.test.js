/* Drives content.js against a minimal Gemini chat page.
   Run:  NODE_PATH="$(npm root -g)" node test/bar.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ORIGIN = 'https://gemini.google.com';
const contentJs = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'content.css'), 'utf8');

// A chat list above a chat bar docked at the bottom, like an open chat.
const PAGE = `<!doctype html><html><head><style>${css}
body{margin:0;height:100vh;display:flex;flex-direction:column}
#chat{flex:1;overflow:auto;position:relative}
#copy{position:absolute;right:30%;bottom:10px;width:40px;height:36px}
#copy-bottom{position:fixed;left:50%;bottom:8px;width:40px;height:36px;transform:translateX(-50%)}
#copy-bottom-right{position:fixed;left:calc(50% + 30px);bottom:8px;width:40px;height:36px}
.input-area-container{height:80px;margin:0 auto 20px;width:600px}
</style></head><body>
<div id="chat"><p>hello</p><button id="copy" onclick="window.copyClicked=true">copy</button></div>
<button id="copy-bottom" onclick="window.bottomCopyClicked=true">copy bottom</button>
<button id="copy-bottom-right">copy next</button>
<input-container><div class="input-area-container"><div contenteditable="true"></div></div></input-container>
</body></html>`;

const CHROME_STUB = `
  const store = {};
  const storageListeners = [];
  window.chrome = { runtime: { id: 'test', lastError: null }, storage: {
    sync: {
      get(keys, cb) { setTimeout(() => cb({ ...store }), 0); },
      set(obj) {
        const changes = {};
        for (const [key, value] of Object.entries(obj)) {
          changes[key] = { oldValue: store[key], newValue: value };
          store[key] = value;
        }
        setTimeout(() => storageListeners.forEach((listener) => listener(changes, 'sync')), 0);
      }
    },
    onChanged: { addListener(listener) { storageListeners.push(listener); } } } };
`;

let failures = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log('  ok   ', name);
  } catch (e) {
    failures++;
    console.log('  FAIL ', name, '\n        ', e.message.split('\n').join('\n         '));
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') errors.push(m.text()); });
  await page.route('**/*', (route) => route.request().url().startsWith(ORIGIN)
    ? route.fulfill({ status: 200, contentType: 'text/html', body: PAGE })
    : route.abort());
  await page.addInitScript({ content: CHROME_STUB });
  await page.addInitScript({ content: contentJs });
  await page.goto(`${ORIGIN}/app/abc123def456`);
  await page.waitForTimeout(800);

  await step('the docked chat bar is tagged and hidden', async () => {
    const info = await page.evaluate(() => ({
      tagged: document.querySelector('.input-area-container').classList.contains('hcb-bar'),
      docked: document.body.classList.contains('hcb-docked'),
      opacity: getComputedStyle(document.querySelector('.input-area-container')).opacity
    }));
    assert.deepStrictEqual(info, { tagged: true, docked: true, opacity: '0' });
  });

  await step('the settings button is placed, with only chat bar settings', async () => {
    const info = await page.evaluate(() => {
      const host = document.getElementById('hcb-pill-host');
      return { exists: Boolean(host), size: host && host.getBoundingClientRect().width };
    });
    assert.ok(info.exists, 'button host exists');
  });

  await step('typing anywhere goes into the chat box and shows the bar', async () => {
    await page.click('#chat');
    await page.keyboard.type('hi');
    await page.waitForTimeout(300);
    const info = await page.evaluate(() => ({
      text: document.querySelector('[contenteditable]').textContent,
      draft: document.body.classList.contains('has-content'),
      opacity: getComputedStyle(document.querySelector('.input-area-container')).opacity
    }));
    assert.strictEqual(info.text, 'hi');
    assert.strictEqual(info.draft, true);
    assert.strictEqual(info.opacity, '1');
  });

  await step('hover reveal leaves response controls clickable', async () => {
    await page.evaluate(() => {
      document.querySelector('[contenteditable]').textContent = '';
      chrome.storage.sync.set({ revealMode: 'hover' });
    });
    await page.waitForTimeout(300);

    await page.evaluate(() => document.querySelector('[contenteditable]').blur());
    await page.locator('#copy-bottom').hover();
    await page.waitForTimeout(300);
    const bottomControlOpacity = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.input-area-container')).opacity);
    assert.strictEqual(bottomControlOpacity, '0', 'hovering a response control in the bottom reveal strip leaves the bar hidden');
    await page.locator('#copy-bottom').click();
    assert.strictEqual(await page.evaluate(() => window.bottomCopyClicked === true), true);

    const gap = await page.evaluate(() => {
      const left = document.querySelector('#copy-bottom').getBoundingClientRect();
      const right = document.querySelector('#copy-bottom-right').getBoundingClientRect();
      return { x: (left.right + right.left) / 2, y: left.top + left.height / 2 };
    });
    await page.mouse.move(gap.x, gap.y, { steps: 10 });
    await page.waitForTimeout(300);
    const gapOpacity = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.input-area-container')).opacity);
    assert.strictEqual(gapOpacity, '0', 'the bar stays hidden while crossing the gap between nearby response controls');

    const barPoint = await page.locator('.input-area-container').evaluate((bar) => {
      const rect = bar.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
    await page.mouse.move(barPoint.x, barPoint.y);
    await page.waitForTimeout(300);
    const revealedOpacity = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.input-area-container')).opacity);
    assert.strictEqual(revealedOpacity, '1');

    const aboveBar = await page.locator('.input-area-container').evaluate((bar) => {
      const rect = bar.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top - 10 };
    });
    await page.mouse.move(aboveBar.x, aboveBar.y);
    await page.waitForTimeout(100);
    const aboveBarOpacity = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.input-area-container')).opacity);
    assert.strictEqual(aboveBarOpacity, '1', 'the narrow area above the bar keeps it revealed');

    await page.mouse.move(gap.x, gap.y);
    await page.waitForTimeout(100);
    const gapWhileRevealedOpacity = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.input-area-container')).opacity);
    assert.strictEqual(gapWhileRevealedOpacity, '1', 'the gap between response controls also keeps it revealed');

    const overlap = await page.evaluate(() => {
      const button = document.querySelector('#copy-bottom');
      const buttonRect = button.getBoundingClientRect();
      const barRect = document.querySelector('.input-area-container').getBoundingClientRect();
      const x = buttonRect.left + buttonRect.width / 2;
      const y = Math.max(buttonRect.top, barRect.top) + 2;
      const hit = document.elementFromPoint(x, y);
      const overlaps = buttonRect.top < barRect.bottom && buttonRect.bottom > barRect.top;
      return {
        overlaps,
        buttonOnTop: !overlaps || Boolean(hit && hit.closest('#copy-bottom'))
      };
    });
    assert.strictEqual(overlap.buttonOnTop, true, 'response controls remain above the bar whenever their rectangles intersect');

    const composerClearOfChatAction = await page.evaluate(() => {
      const action = document.querySelector('#copy').getBoundingClientRect();
      const bar = document.querySelector('.input-area-container').getBoundingClientRect();
      return action.bottom <= bar.top || action.top >= bar.bottom;
    });
    assert.strictEqual(composerClearOfChatAction, true, 'the revealed bar stays below response controls in the conversation');

    await page.evaluate(() => { window.bottomCopyClicked = false; });
    await page.locator('#copy-bottom').click();
    assert.strictEqual(await page.evaluate(() => window.bottomCopyClicked === true), true);
    const afterButtonClickOpacity = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.input-area-container')).opacity);
    assert.strictEqual(afterButtonClickOpacity, '1', 'moving to and clicking a response control does not hide the bar');

    await page.locator('#chat p').hover();
    await page.waitForTimeout(300);
    const outsideOpacity = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.input-area-container')).opacity);
    assert.strictEqual(outsideOpacity, '0', 'moving away from the bar and response controls hides it');

    await page.click('#copy');
    await page.waitForTimeout(300);
    const info = await page.evaluate(() => ({
      clicked: window.copyClicked === true,
      opacity: getComputedStyle(document.querySelector('.input-area-container')).opacity
    }));
    assert.strictEqual(info.clicked, true);
    assert.strictEqual(info.opacity, '0');
    await page.waitForTimeout(700);
    const restoredStyles = await page.evaluate(() => {
      const button = document.querySelector('#copy-bottom');
      return {
        position: button.style.getPropertyValue('position'),
        zIndex: button.style.getPropertyValue('z-index')
      };
    });
    assert.deepStrictEqual(restoredStyles, { position: '', zIndex: '' });
  });

  await step('the new-chat screen is left alone, and chats are hidden again', async () => {
    const state = () => page.evaluate(() => ({
      active: document.body.classList.contains('hcb-active'),
      opacity: getComputedStyle(document.querySelector('.input-area-container')).opacity,
      pill: getComputedStyle(document.getElementById('hcb-pill-host')).display !== 'none'
    }));
    await page.evaluate(() => { document.activeElement.blur(); history.pushState({}, '', '/app'); });
    await page.waitForTimeout(500);
    assert.deepStrictEqual(await state(), { active: false, opacity: '1', pill: false });
    const before = await page.evaluate(() => document.querySelector('[contenteditable]').textContent);
    await page.keyboard.type('x');
    const after = await page.evaluate(() => document.querySelector('[contenteditable]').textContent);
    assert.strictEqual(after, before, 'type anywhere is off on the new-chat screen');
    await page.evaluate(() => history.pushState({}, '', '/gem/abc/abcdef123456'));
    await page.waitForTimeout(500);
    assert.deepStrictEqual((await state()).active && (await state()).pill, true);
  });

  await step('no script errors or warnings', async () => assert.deepStrictEqual(errors, []));

  await browser.close();
  console.log(failures ? `\n${failures} failing` : '\nall passing');
  process.exit(failures ? 1 : 0);
})();
