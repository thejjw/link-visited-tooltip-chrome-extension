const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const en = require('../extension/_locales/en/messages.json');
const ko = require('../extension/_locales/ko/messages.json');

// Isolate each worker and count privileged calls, not just empty replies.
function worker(messages = en) {
    const local = {}, sync = {}, session = {}, calls = [], listeners = {};
    const tab = { id: 7, url: 'https://shop.example.org/' };
    const sender = { tab, url: 'https://frame.test/' };
    const event = key => ({ addListener(fn) { listeners[key] = fn; } });
    const storage = data => ({
        setAccessLevel() {},
        get: async defaults => ({ ...(typeof defaults === 'object' ? defaults : {}), ...data }),
        set: async values => Object.assign(data, values), remove: async key => delete data[key]
    });
    const chrome = {
        i18n: { getMessage: (key, value) => messages[key].message.replace('$1', value), getUILanguage: () => 'en-US' },
        storage: { local: storage(local), sync: storage(sync), session: storage(session), onChanged: event('change') },
        tabs: { query: async () => [tab], get: async () => tab, sendMessage: async () => {},
            onRemoved: event('close'), onUpdated: event('navigate'), onReplaced: event('replace'),
            create: ({ url }) => { listeners.opened = url; } },
        action: { onClicked: event('toggle'), setBadgeText: ({ text }) => { listeners.badge = text; }, setTitle() {}, setBadgeBackgroundColor() {} },
        contextMenus: { onClicked: event('menu'), removeAll() {}, create() {} },
        runtime: { onInstalled: event('install'), onStartup: event('startup'), onMessage: event('message'), getURL: value => value },
        history: { async getVisits() { calls.push('history'); return [{ visitTime: Date.now(), isLocal: true }]; } },
        bookmarks: { async search() { calls.push('bookmarks'); return [{}]; } }
    };
    const navigator = { locks: { request: (_, run) => run() } };
    const scope = vm.createContext({ chrome, navigator, URL, importScripts: (...files) => files.forEach(run) });
    function run(file) {
        vm.runInContext(fs.readFileSync(require.resolve('../extension/' + file), 'utf8'), scope);
    }
    run('service.js');
    const lookup = (url = 'https://target.test/', details = false, type = 'lvt:lookup') => new Promise(resolve => {
        listeners.message({ type, url, details }, sender, resolve);
    });
    const menu = menuItemId => listeners.menu({ menuItemId }, tab);
    return { local, sync, chrome, calls, listeners, sender, tab, lookup, menu };
}

test('OFF survives extension and browser updates', async () => {
    const { listeners, lookup, calls } = worker();
    await listeners.toggle();
    for (const reason of ['update', 'chrome_update']) {
        await listeners.install({ reason });
        await listeners.change({}, 'local');
        assert.equal(listeners.badge, 'OFF');
        assert.equal(await lookup(), null);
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
    assert.ok((await lookup()).error);
    assert.deepEqual(calls, []);
});

test('site toggle never removes a parent; manage handles inherited exclusions', async () => {
    const { listeners, sync, tab, calls, lookup, menu } = worker();
    await menu('site');
    tab.url = 'https://sub.shop.example.org/';
    await menu('site');
    assert.equal(listeners.opened, 'options.html#domains');
    assert.deepEqual([...sync.domain_exclusions], ['shop.example.org']);
    await lookup();
    assert.deepEqual(calls, []);
    tab.url = 'https://shop.example.org/';
    await menu('site');
    assert.equal(await lookup(), '\u2605 Visited just now');
});

test('pause follows a tab through navigation and replacement, not another tab or reuse', async () => {
    const { tab, calls, menu, lookup, listeners } = worker();
    await menu('pause');
    tab.url = 'https://next.test';
    await lookup();
    await listeners.replace(9, 7);
    tab.id = 9;
    await lookup();
    assert.deepEqual(calls, []);
    tab.id = 8;
    assert.ok(await lookup());
    tab.id = 9;
    await listeners.close(9);
    assert.ok(await lookup());
    await menu('pause');
    await menu('pause');
    assert.ok(await lookup());
});

test('bookmark and history errors are independent, count and time share device scope', async () => {
    const { chrome, sync, lookup } = worker();
    const newest = Date.now() - 3905000;
    chrome.history.getVisits = async () => { throw Error('history unavailable'); };
    assert.equal(await lookup(), '\u2605 Bookmarked');
    chrome.history.getVisits = async () => [];
    assert.equal(await lookup(), '\u2605 Bookmarked');
    chrome.bookmarks.search = async () => { throw Error('bookmarks unavailable'); };
    assert.equal(await lookup(), '');
    chrome.history.getVisits = async () => [{ visitTime: newest, isLocal: false }, { visitTime: newest - 86400000, isLocal: true }];
    const relative = 'Visited 1 hour, 5 mins ago';
    assert.equal(await lookup(), relative);
    const detailed = relative + '\n' + new Date(newest).toLocaleString('en-US');
    assert.equal(await lookup(undefined, true), detailed);
    sync.show_timestamp = sync.show_count = true;
    assert.equal(await lookup(), detailed + '\n2 visits');
    sync.local_only = true;
    assert.match(await lookup(), /^Visited 1 day ago\n.+\n1 visit$/);
    chrome.history.getVisits = async () => [{ visitTime: newest, isLocal: false }];
    assert.equal(await lookup(), '');
});

test('Korean localized visit text and matching catalog keys', async () => {
    assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
    const { sync, lookup } = worker(ko);
    sync.show_count = true;
    assert.equal(await lookup(), '\u2605 방금 방문\n방문 1회');
});
