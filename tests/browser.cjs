// Run with playwright-core and its matching Chromium, in a disposable browser profile.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const extract = require('./extract.cjs');
const { test } = require('node:test');

// Observe the isolated world via DevTools; never expose test hooks to web pages.
test('hover, keyboard, privacy and preferences in Chromium', async t => {
    const dir = extract(t);
    const context = await chromium.launchPersistentContext('', {
        channel: 'chromium', headless: true, deviceScaleFactor: 1.5,
        args: ['--lang=en-US', `--disable-extensions-except=${dir}`, `--load-extension=${dir}`]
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
    await until('typeof eligible === "function"');
    assert.equal(await read('!!host'), false);
    await read(`globalThis.sent = 0; const send = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = (...args) => { if (args[0].type === 'lvt:lookup') sent++; return send(...args); }`);
    assert.equal(await read('(async () => { try { await chrome.storage.sync.get(null); return true; } catch { return false; } })()'), false);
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
    await page.mouse.move(200, 200);
    await page.hover('#a');
    await until('canvas.width > 0');
    const beforeChange = await read('sent');
    await page.evaluate(() => { document.querySelector('#a').href = '/unknown'; });
    await until('!canvas.width');
    await page.evaluate(() => { document.querySelector('#a').href = location.href; });
    await page.hover('#a span:last-child');
    assert.equal(await read('sent'), beforeChange);
    await worker.evaluate(() => chrome.history.addUrl({ url: 'http://localhost/' }));
    await page.mouse.move(200, 200);
    await page.hover('#a');
    await until('canvas.width && active.url === location.href');
    const hostBeforeDelete = await observable();
    await worker.evaluate(() => chrome.history.deleteUrl({ url: 'http://localhost/' }));
    await until('!canvas.width && active.dismissed');
    assert.deepEqual(await observable(), hostBeforeDelete);
    await page.evaluate(() => { document.querySelector('#a').href = '/visited'; });
    await page.mouse.move(200, 200);
    await page.evaluate(() => {
        const dialog = document.createElement('dialog');
        dialog.innerHTML = '<a href="/visited">Dialog link</a>';
        document.body.append(dialog);
        dialog.showModal();
    });
    await page.hover('dialog a');
    await until('canvas.width && canvas.matches(":popover-open")');
    await page.evaluate(() => document.querySelector('dialog').remove());
    await until('!canvas.width');
    await page.evaluate(() => {
        const menu = document.createElement('div');
        menu.popover = 'auto';
        menu.innerHTML = '<a href="/visited">Menu link</a>';
        document.body.append(menu);
        menu.showPopover();
    });
    await page.hover('[popover] a');
    await until('canvas.width');
    assert.ok(await page.evaluate(() => document.querySelector('[popover]').matches(':popover-open')));
    await page.evaluate(() => document.querySelector('[popover]').remove());
    await until('!canvas.width');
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
    await worker.evaluate(async () => {
        const url = 'http://localhost/removed';
        await chrome.history.addUrl({ url });
        await chrome.history.deleteUrl({ url });
    });
    await until('active?.dismissed');
    await read('finish("Visited just now"); finish = null');
    assert.equal(await read('canvas.width'), 0);
    await page.mouse.move(200, 200);
    await page.hover('#a');
    await until('typeof finish === "function"');
    await worker.evaluate(() => chrome.storage.local.set({ lvt_disabled: true }));
    await until('!settings && !active');
    await read('finish("Visited just now"); chrome.runtime.sendMessage = send');
    assert.equal(await read('canvas.width'), 0);
    await worker.evaluate(() => chrome.storage.local.set({ lvt_disabled: false }));
    const options = await context.newPage();
    await options.goto(`chrome-extension://${origin}/options.html`);
    await options.setViewportSize({ width: 375, height: 800 });
    await options.waitForFunction(() => document.querySelector('#transparency-slider').value === '0.2');
    await options.emulateMedia({ colorScheme: 'dark' });
    await options.check('#announce');
    await options.selectOption('#position', 'top-left');
    await options.click('[data-value="0.65"]');
    await options.check('#timestamp');
    await options.check('#count');
    await options.fill('#delay', '120');
    await options.press('#delay', 'Tab');
    await options.waitForFunction(async () => (await chrome.storage.sync.get('hover_delay')).hover_delay === 120);
    await page.bringToFront();
    await page.focus('#b');
    await page.keyboard.press('Tab');
    await until('canvas.width && active.keyboard && settings.announce');
    assert.ok(await read('settings.hover_delay === 120 && settings.tooltip_opacity === 0.65'));
    const tree = await session.send('Accessibility.getFullAXTree');
    assert.ok(tree.nodes.some(n => n.name?.value?.includes('Visited just now')));
    assert.equal(await page.evaluate(() => window.find('Visited just now')), false);
    await options.bringToFront();
    await options.fill('#domain-input', 'LOCALHOST');
    await options.press('#domain-input', 'Enter');
    await options.waitForSelector('.domain-item');
    assert.equal(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const download = options.waitForEvent('download');
    await options.click('#export');
    const exported = await download;
    assert.deepEqual(JSON.parse(require('node:fs').readFileSync(await exported.path(), 'utf8')), ['localhost']);
    const importList = entries => options.setInputFiles('#file', {
        name: 'domains.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(entries))
    });
    await importList(['safe.test', 'https://bad.test']);
    await options.waitForSelector('#status.error');
    assert.equal(await options.locator('.domain-item').count(), 1);
    await importList(['LOCALHOST', 'my_app.test', 'my_app.test']);
    await options.waitForFunction(() => document.querySelectorAll('.domain-item').length === 2);
    await options.locator('.domain-item').filter({ hasText: 'my_app.test' }).locator('button').click();
    await options.waitForFunction(() => document.querySelectorAll('.domain-item').length === 1);
    if (process.env.SCREENSHOTS) {
        await options.screenshot({ path: 'mobile.png', fullPage: true, scale: 'css' });
        await options.emulateMedia({ colorScheme: 'light' });
        await options.setViewportSize({ width: 1100, height: 850 });
        await options.screenshot({ path: 'desktop.png', fullPage: true, scale: 'css' });
    }
    await page.bringToFront();
    // The pointer was still on #a when the options tab took focus.
    await page.mouse.move(200, 200);
    await page.hover('#a');
    await until('settings === null && !host?.isConnected');
    assert.equal(await read(`send({type:'lvt:lookup',url:'http://localhost/visited'})`), null);
    await options.bringToFront();
    await options.click('.remove-btn');
    await options.waitForSelector('#no-exclusions');
    await page.bringToFront();
    await page.hover('#edge');
    await until('canvas.width');
    assert.match(await read(`send({type:'lvt:lookup',url:'http://localhost/visited'})`), /^Visited just now\n.+\n1 visit$/);
    await worker.evaluate(() => chrome.bookmarks.create({ title: 'Saved', url: 'http://localhost/unknown' }));
    assert.equal(await read(`send({type:'lvt:lookup',url:'http://localhost/unknown'})`), '\u2605 Bookmarked');
    await options.bringToFront();
    options.once('dialog', dialog => dialog.accept());
    await options.click('#reset');
    await options.waitForFunction(() => document.querySelector('#transparency-slider').value === '0.2');
    assert.equal(await options.isChecked('#announce'), false);
    assert.equal(await options.inputValue('#position'), 'auto');

});

test('Incognito opt-in shows only bookmarks and opens preferences in regular windows', async t => {
    const dir = extract(t);
    const fs = require('node:fs');
    const profile = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'lvt-private-'));
    const launch = () => chromium.launchPersistentContext(profile, {
        channel: 'chromium', headless: true,
        args: ['--lang=en-US', `--disable-extensions-except=${dir}`, `--load-extension=${dir}`]
    });
    const first = await launch();
    const initialWorker = first.serviceWorkers()[0] || await first.waitForEvent('serviceworker');
    const origin = new URL(initialWorker.url()).host;
    try {
        const manager = await first.newPage();
        await manager.goto(`chrome://extensions/?id=${origin}`);
        await manager.locator('#allow-incognito').click();
        await manager.waitForFunction(id => new Promise(resolve => {
            chrome.developerPrivate.getExtensionInfo(id, info => resolve(info?.incognitoAccess.isActive));
        }), origin, { timeout: 5000 });
    } finally { await first.close(); }
    // Restart after changing Chrome's per-profile permission to get a fresh worker.
    const context = await launch();
    t.after(async () => {
        await context.close();
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    });
    const service = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 8000 });
    await service.evaluate(async () => {
        await chrome.history.addUrl({ url: 'http://localhost/visited' });
        await chrome.bookmarks.create({ title: 'Saved', url: 'http://localhost/unknown' });
    });
    assert.ok(await service.evaluate(() => chrome.extension.isAllowedIncognitoAccess()));
    const opened = context.waitForEvent('page', { timeout: 5000 });
    const privateId = await service.evaluate(async () => {
        const win = await chrome.windows.create({ incognito: true, url: 'about:blank' });
        return win.id;
    });
    const privatePage = await opened;
    const privateSession = await context.newCDPSession(privatePage);
    let privateWorld;
    privateSession.on('Runtime.executionContextCreated', ({ context }) => {
        if (context.origin.includes(origin)) privateWorld = context.id;
    });
    await privateSession.send('Runtime.enable');
    await privatePage.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<p>Private</p>' }));
    await privatePage.goto('http://localhost/');
    assert.ok(privateWorld);
    const result = await privateSession.send('Runtime.evaluate', {
        contextId: privateWorld, awaitPromise: true, returnByValue: true,
        expression: `Promise.all(['/visited','/unknown'].map(path => chrome.runtime.sendMessage({
            type: 'lvt:lookup', url: location.origin + path, details: true
        })))`
    });
    assert.deepEqual(result.result.value, ['', '\u2605 Bookmarked']);
    for (const domains of [false, true]) {
        const settingsPage = context.waitForEvent('page', { timeout: 5000 });
        await service.evaluate(async ([id, manage]) => {
            const [tab] = await chrome.tabs.query({ windowId: id });
            await openOptions(tab, manage);
        }, [privateId, domains]);
        const regular = await settingsPage;
        await regular.waitForURL(`chrome-extension://${origin}/options.html${domains ? '#domains' : ''}`);
        assert.equal(await regular.evaluate(() => chrome.extension.inIncognitoContext), false);
    }
});
