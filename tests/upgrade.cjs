const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

// Keep both the profile and unpacked path stable so Chrome updates the same installation.
for (const optional of [false, true]) {
    const prior = optional ? 'optional bookmarks without a grant' : '1.6.0';
    test(`unpacked upgrade from ${prior} preserves OFF and requires bookmarks`, async t => {
        const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lvt-upgrade-'));
        t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 }));
        const ext = path.join(temp, 'extension');
        const repo = path.resolve(__dirname, '..');
        const archive = path.join(temp, 'previous.tar');
        execFileSync('git', ['-C', repo, 'archive', '-o', archive, '9920803544', 'extension']);
        execFileSync('tar', ['-xf', 'previous.tar'], { cwd: temp });
        if (optional) {
            // Exercise the unpublished 1.6.1 permission transition without depending
            // on a development commit surviving a squash merge.
            const file = path.join(ext, 'manifest.json');
            const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
            manifest.version = '1.6.1';
            manifest.optional_permissions = ['bookmarks'];
            manifest.permissions = manifest.permissions.filter(name => name !== 'bookmarks');
            fs.writeFileSync(file, JSON.stringify(manifest));
        }
        const launch = () => chromium.launchPersistentContext(path.join(temp, 'profile'), {
            channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`]
        });
        const service = context => context.serviceWorkers()[0] || context.waitForEvent('serviceworker', { timeout: 8000 });
        const old = await launch();
        try {
            const worker = await service(old);
            const options = await old.newPage();
            await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
            await options.waitForSelector('#version:not(:empty)');
            await options.waitForFunction(async () => (await chrome.storage.local.get('lvt_disabled')).lvt_disabled === false);
            assert.equal(await worker.evaluate(() => chrome.permissions.contains({ permissions: ['bookmarks'] })), !optional);
            await worker.evaluate(async () => {
                await chrome.storage.local.set({ lvt_disabled: true });
                await chrome.storage.sync.set({ tooltip_opacity: 0.5, domain_exclusions: ['my_app.test'] });
            });
        } finally { await old.close(); }
        fs.rmSync(ext, { recursive: true });
        fs.cpSync(path.join(repo, 'extension'), ext, { recursive: true });
        const context = await launch();
        try {
            const worker = await service(context);
            const options = await context.newPage();
            await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
            await options.waitForFunction(() => document.querySelector('#transparency-slider').value === '0.5');
            assert.equal(await options.locator('.domain-item span').textContent(), 'my_app.test');
            assert.ok(await worker.evaluate(async () => (await chrome.storage.local.get('lvt_disabled')).lvt_disabled));
            assert.ok(await worker.evaluate(() => chrome.permissions.contains({ permissions: ['bookmarks'] })));
            await options.waitForFunction(async () => {
                const tab = await chrome.tabs.getCurrent();
                return await chrome.action.getBadgeText({ tabId: tab.id }) === 'OFF';
            }, null, { timeout: 4000 });
        } finally { await context.close(); }
    });
}
