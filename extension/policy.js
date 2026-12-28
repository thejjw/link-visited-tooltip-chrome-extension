// Do not distribute the user's exclusion list to every content script.
const trusted = Promise.all([chrome.storage.local, chrome.storage.sync].map(area =>
    area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })));
const pauseKey = id => `paused:${id}`;
chrome.action.setBadgeBackgroundColor({ color: '#b3261e' });

// A parent exclusion takes precedence over a redundant exact entry.
function exclusion(host, domains) {
    const name = host.replace(/\.$/, '');
    return domains.find(d => name.endsWith('.' + d.toLowerCase())) ||
        domains.find(d => name === d.toLowerCase());
}

function pageHost(value) {
    if (!value || !URL.canParse(value)) return null;
    const page = new URL(value);
    return ['http:', 'https:', 'file:'].includes(page.protocol) ? page.hostname : null;
}

// Share one snapshot across a badge refresh, never across privileged lookups.
async function snapshot(id, display = false) {
    await trusted;
    const [local, session, sync] = await Promise.all([
        chrome.storage.local.get('lvt_disabled'),
        chrome.storage.session.get(id === undefined ? null : pauseKey(id)),
        chrome.storage.sync.get(display ? { ...preferences, domain_exclusions: [] } : { domain_exclusions: [] })
    ]);
    const { domain_exclusions: domains, ...options } = sync;
    return { disabled: local.lvt_disabled, session, domains, options };
}

function policy(tab, state) {
    const host = pageHost(tab.url);
    const blocked = host && exclusion(host, state.domains);
    const badge = state.disabled ? 'OFF' : state.session[pauseKey(tab.id)] ? 'II' : blocked ? 'X' : '';
    return { blocked, badge, allowed: host !== null && !badge };
}

async function authorize(sender) {
    if (!sender.tab?.url || !sender.url) return null;
    const frame = pageHost(sender.url.startsWith('about:') ? sender.origin : sender.url);
    if (frame === null) return null;
    const state = await snapshot(sender.tab.id, true);
    return policy(sender.tab, state).allowed && !exclusion(frame, state.domains) ? state.options : null;
}

// Restricted pages and tabs closed during enumeration have no receiver.
function notify(tab, type) {
    chrome.tabs.sendMessage(tab.id, { type }).catch(() => {});
}

// Prevent slow reads from overwriting a newer navigation or setting change.
let generation = 0;
const updating = new Map();
async function updateBadge(tab, state, version) {
    if (version !== generation) return;
    const token = {};
    updating.set(tab.id, token);
    try {
        const { badge, blocked } = policy(tab, await state);
        if (version !== generation || updating.get(tab.id) !== token) return;
        const title = badge === 'OFF' ? message('disabled') : badge === 'II' ? message('paused') :
            blocked ? message('excludedBy', blocked) : message('toggle');
        await Promise.all([
            chrome.action.setBadgeText({ tabId: tab.id, text: badge }),
            chrome.action.setTitle({ tabId: tab.id, title })
        ]);
    } finally {
        if (updating.get(tab.id) === token) updating.delete(tab.id);
    }
}

async function refreshAll(badges = true) {
    const version = badges ? ++generation : generation;
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) notify(tab, 'lvt:invalidate');
    if (!badges || !tabs.length || version !== generation) return;
    const state = snapshot();
    await Promise.allSettled(tabs.map(tab => updateBadge(tab, state, version)));
}
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session') return refreshAll(!!(changes.lvt_disabled || changes.domain_exclusions));
    for (const key of Object.keys(changes)) {
        if (!key.startsWith('paused:')) continue;
        chrome.tabs.get(Number(key.slice(7))).then(tab => {
            notify(tab, 'lvt:invalidate');
            return updateBadge(tab, snapshot(tab.id), generation);
        }).catch(() => {});
    }
});
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
    if (change.status === 'loading') updateBadge(tab, snapshot(tab.id), generation).catch(() => {});
});
chrome.tabs.onRemoved.addListener(id => chrome.storage.session.remove(pauseKey(id)));
chrome.tabs.onReplaced.addListener(async (added, removed) => {
    const key = pauseKey(removed);
    if ((await chrome.storage.session.get(key))[key]) {
        await chrome.storage.session.set({ [pauseKey(added)]: true });
        await chrome.storage.session.remove(key);
    }
});
// Session storage is cleared on extension reload, not on ordinary worker suspension.
chrome.storage.session.get('badges_ready').then(async state => {
    if (!state.badges_ready) {
        await refreshAll();
        await chrome.storage.session.set({ badges_ready: true });
    }
});
chrome.runtime.onInstalled.addListener(async () => {
    await chrome.contextMenus.removeAll();
    for (const id of ['site', 'pause', 'manage', 'options']) {
        const item = { id, title: message(id), contexts: ['action'] };
        if (id === 'site') item.documentUrlPatterns = ['http://*/*', 'https://*/*'];
        chrome.contextMenus.create(item);
    }
});
chrome.action.onClicked.addListener(async () => {
    const { lvt_disabled } = await chrome.storage.local.get('lvt_disabled');
    await chrome.storage.local.set({ lvt_disabled: !lvt_disabled });
});

// A spanning extension cannot open an extension page in a private window.
async function openOptions(tab, domains = false) {
    if (!domains && !tab?.incognito) return chrome.runtime.openOptionsPage();
    const url = chrome.runtime.getURL('options.html' + (domains ? '#domains' : ''));
    if (!tab?.incognito) return chrome.tabs.create({ url });
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    const normal = windows.find(item => !item.incognito);
    if (!normal) return chrome.windows.create({ url, incognito: false });
    await chrome.tabs.create({ url, windowId: normal.id });
    return chrome.windows.update(normal.id, { focused: true });
}
chrome.contextMenus.onClicked.addListener(async ({ menuItemId }, tab) => {
    if (menuItemId === 'options') return openOptions(tab);
    if (menuItemId === 'manage') return openOptions(tab, true);
    if (!tab) return;
    try {
        // Never add or remove synced domains from a private window.
        if (menuItemId === 'pause' || (menuItemId === 'site' && tab.incognito)) {
            const key = pauseKey(tab.id);
            if ((await chrome.storage.session.get(key))[key]) await chrome.storage.session.remove(key);
            else await chrome.storage.session.set({ [key]: true });
        } else if (menuItemId === 'site' && /^https?:/.test(tab.url)) {
            const host = hostname(new URL(tab.url).hostname);
            const changed = await editDomains(domains => {
                const blocked = exclusion(host, [...domains]);
                if (blocked && blocked !== host) return false;
                if (!domains.delete(host)) domains.add(host);
            });
            if (!changed) await openOptions(tab, true);
        }
    } catch {
        await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
    }
});
