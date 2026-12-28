// Run with playwright-core and its matching Chromium, in a disposable browser profile.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');

// Observe the isolated world via DevTools; never expose test hooks to web pages.
test('hover, keyboard, privacy and preferences in Chromium', async t => {
    const dir = path.resolve(__dirname, '../extension');
    const context = await chromium.launchPersistentContext('', {
        channel: 'chromium', headless: true, deviceScaleFactor: 1.5,
        args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`]
    });
    t.after(() => context.close());
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const origin = new URL(worker.url()).host;
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    const session = await context.newCDPSession(page);
    let world;
    session.on('Runtime.executionContextCreated', ({ context }) => {
        if (context.origin.includes(origin)) world = context.id;
    });
    await session.send('Runtime.enable');
    const read = async expression => {
        const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
            contextId: world, expression, returnByValue: true, awaitPromise: true
        });
        if (exceptionDetails) throw Error(exceptionDetails.exception.description);
        return result.value;
    };
    const until = async expression => {
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline) {
            if (world && await read(expression)) return;
            await page.evaluate(() => new Promise(requestAnimationFrame));
        }
        assert.fail(`Timed out: ${expression} (world ${world})`);
    };
    const html = `<a id="a" href="/visited"><span>First</span><span> child</span></a>
        <a id="b" href="/unknown">Second</a><div id="component"></div>
        <a id="edge" style="position:fixed;bottom:0;right:0" href="/visited">Edge</a>
        <script>component.attachShadow({mode:'open'}).innerHTML = '<a href="/visited">Inside</a> <a href="/unknown">Other</a>';</script>`;
    await page.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    await worker.evaluate(() => chrome.history.addUrl({ url: 'http://localhost/visited' }));
    await page.goto('http://localhost/');
    await until('typeof settings !== "undefined" && settings');
    await read(`globalThis.sent = 0; const send = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = (...args) => { sent++; return send(...args); }`);
    await page.evaluate(() => {
        const a = document.querySelector('a');
        a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        a.focus();
        a.blur();
    });
    assert.equal(await read('sent'), 0);
    await page.hover('#b');
    await until('sent === 1');
    const observable = () => page.evaluate(() => {
        const host = document.documentElement.lastElementChild;
        return [host.outerHTML, host.getBoundingClientRect().toJSON(), host.scrollWidth, host.scrollHeight,
            document.body.innerText, window.find('Visited'), document.elementFromPoint(500, 300).tagName];
    });
    const miss = await observable();
    await page.hover('#a span:first-child');
    await until('canvas.width > 0');
    assert.deepEqual(await observable(), miss);
    assert.equal(miss[5], false);
    await page.hover('#a span:last-child');
    assert.equal(await read('sent'), 2);
    await page.keyboard.press('Escape');
    await page.hover('#a span:first-child');
    assert.equal(await read('canvas.width'), 0);
    await page.hover('#edge');
    await until('canvas.width > 0');
    assert.ok(await read('canvas.getBoundingClientRect().right <= innerWidth && canvas.getBoundingClientRect().bottom <= innerHeight'));
    await page.getByText('Inside').hover();
    await until('canvas.width > 0 && active.node.textContent === "Inside"');
    await page.getByText('Other').hover();
    await until('!canvas.width && active.node.textContent === "Other"');
    await page.mouse.move(200, 200);
    await page.focus('#b');
    await page.keyboard.press('Tab');
    await until('canvas.width && active.keyboard');
    await page.keyboard.press('Tab');
    await until('!canvas.width && active.node.textContent === "Other"');
    // Hold a real response across leave, then across a policy change.
    await read('chrome.runtime.sendMessage = () => new Promise(resolve => { globalThis.finish = resolve; })');
    await page.hover('#a');
    await until('typeof finish === "function"');
    await page.mouse.move(200, 200);
    await read('finish("Visited just now"); finish = null');
    assert.equal(await read('canvas.width'), 0);
    await page.hover('#a');
    await until('typeof finish === "function"');
    await worker.evaluate(() => chrome.storage.local.set({ lvt_disabled: true }));
    await until('!settings && !active');
    await read('finish("Visited just now"); chrome.runtime.sendMessage = send');
    assert.equal(await read('canvas.width'), 0);
    await worker.evaluate(() => chrome.storage.local.set({ lvt_disabled: false }));
    await until('settings');
    const options = await context.newPage();
    await options.goto(`chrome-extension://${origin}/options.html`);
    await options.setViewportSize({ width: 375, height: 800 });
    assert.equal(await options.inputValue('#transparency-slider'), '0.2');
    await options.click('[data-value="0.65"]');
    await options.check('#timestamp');
    await options.check('#count');
    await options.fill('#delay', '120');
    await options.press('#delay', 'Tab');
    await until('settings?.hover_delay === 120 && settings.tooltip_opacity === 0.65');
    await options.fill('#domain-input', 'LOCALHOST');
    await options.press('#domain-input', 'Enter');
    await options.waitForSelector('.domain-item');
    assert.equal(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.SCREENSHOTS) {
        await options.screenshot({ path: 'mobile.png', fullPage: true, scale: 'css' });
        await options.setViewportSize({ width: 1100, height: 850 });
        await options.screenshot({ path: 'desktop.png', fullPage: true, scale: 'css' });
    }
    await page.bringToFront();
    assert.equal(await read(`send({type:'lvt:lookup',url:'http://localhost/visited'})`), '');
    await options.click('.remove-btn');
    await options.waitForSelector('#no-exclusions');
    await page.bringToFront();
    await until('settings');
    assert.match(await read(`send({type:'lvt:lookup',url:'http://localhost/visited'})`), /^Visited just now\n.+\n1 visit$/);
});
