const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../extension/worker.js'), 'utf8');

// Isolate each service worker and count privileged calls, not just empty replies.
function worker() {
    const local = {}, sync = {}, calls = [], listeners = {};
    const event = key => ({ addListener(fn) { listeners[key] = fn; } });
    const storage = data => ({ get: async () => data, set: async values => Object.assign(data, values) });
    const chrome = {
        storage: { local: storage(local), sync: storage(sync) },
        action: { onClicked: event('toggle'), setBadgeText: ({ text }) => { listeners.badge = text; }, setBadgeBackgroundColor() {} },
        contextMenus: { onClicked: event('menu'), removeAll() {}, create() {} },
        runtime: { onInstalled: event('install'), onMessage: event('message') },
        permissions: { onRemoved: event('revoke') },
        history: { async getVisits() { calls.push('history'); return [{ visitTime: Date.now() }]; } },
        bookmarks: { search() { calls.push('bookmarks'); return [{}]; } }
    };
    vm.runInNewContext(source, { chrome, URL });
    const tab = { url: 'https://shop.example.org/' };
    const sender = { tab, url: 'https://frame.test/' };
    const lookup = (url = 'https://target.test/', details = false) => new Promise(resolve => {
        listeners.message({ type: 'lvt:lookup', url, details }, sender, resolve);
    });
    return { local, sync, chrome, calls, listeners, sender, tab, lookup };
}

test('OFF survives updates and excludes all lookups until toggled back', async () => {
    const { listeners, lookup, calls } = worker();
    await listeners.toggle();
    for (const reason of ['update', 'chrome_update']) {
        await listeners.install({ reason });
        assert.equal(listeners.badge, 'OFF');
        assert.equal(await lookup(), '');
    }
    assert.deepEqual(calls, []);
    await listeners.toggle();
    assert.equal(await lookup(), '\u2605 Visited just now');
});

test('deny excluded top, frame, inherited origin, bad URL and storage failure before access', async () => {
    const { sync, sender, lookup, calls, chrome } = worker();
    sync.domain_exclusions = ['EXAMPLE.org'];
    await lookup();
    sync.domain_exclusions = ['frame.test'];
    await lookup();
    sender.url = 'about:blank';
    sender.origin = 'https://sub.frame.test';
    await lookup();
    sender.origin = 'https://notframe.test';
    await lookup('javascript:void(0)');
    await lookup('invalid');
    assert.deepEqual(calls, []);
    assert.equal(await lookup(), '\u2605 Visited just now');
    calls.length = 0;
    chrome.storage.sync.get = async () => { throw Error('unavailable'); };
    await lookup();
    assert.deepEqual(calls, []);
});

test('site action deduplicates the top-level hostname and honors parents', async () => {
    const { listeners, sync, tab, calls, lookup } = worker();
    const disable = () => listeners.menu({ menuItemId: 'lvt-disable-site' }, tab);
    await disable();
    tab.url = 'https://sub.shop.example.org/';
    await disable();
    assert.deepEqual([...sync.domain_exclusions], ['shop.example.org']);
    await lookup();
    assert.deepEqual(calls, []);
});

test('optional bookmarks, latest visit, exact time and retained count', async () => {
    const { chrome, sync, lookup } = worker();
    const newest = Date.now() - 3905000;
    chrome.history.getVisits = async () => { throw Error('history unavailable'); };
    assert.equal(await lookup(), '\u2605 Bookmarked');
    chrome.history.getVisits = async () => [];
    assert.equal(await lookup(), '\u2605 Bookmarked');
    delete chrome.bookmarks;
    assert.equal(await lookup(), '');
    chrome.history.getVisits = async () => [{ visitTime: newest }, { visitTime: newest - 86400000 }];
    const relative = 'Visited 1 hour, 5 mins ago';
    assert.equal(await lookup(), relative);
    const detailed = relative + '\n' + new Date(newest).toLocaleString();
    assert.equal(await lookup(undefined, true), detailed);
    sync.show_timestamp = sync.show_count = true;
    chrome.bookmarks = { search() { throw Error('revoked'); } };
    assert.equal(await lookup(), detailed + '\n2 visits');
});
