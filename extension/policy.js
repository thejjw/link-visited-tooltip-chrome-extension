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

// Re-read before every privileged request; a cached renderer grant is not authorization.
async function policy(tab) {
    await trusted;
    const key = pauseKey(tab.id);
    const [local, session, sync] = await Promise.all([
        chrome.storage.local.get('lvt_disabled'), chrome.storage.session.get(key),
        chrome.storage.sync.get({ ...preferences, domain_exclusions: [] })
    ]);
    const { domain_exclusions: domains, ...options } = sync;
    const host = pageHost(tab.url);
    const blocked = host && exclusion(host, domains);
    const badge = local.lvt_disabled ? 'OFF' : session[key] ? 'II' : blocked ? 'X' : '';
    return { options, domains, blocked, badge, allowed: host !== null && !badge };
}

async function authorize(sender) {
    if (!sender.tab?.url || !sender.url) return null;
    const frame = pageHost(sender.url.startsWith('about:') ? sender.origin : sender.url);
    if (frame === null) return null;
    const { allowed, domains, options } = await policy(sender.tab);
    return allowed && !exclusion(frame, domains) ? options : null;
}

// Refresh only affected tabs. Pages without a content script have no message receiver.
async function refreshTab(tab, invalidate = true) {
    if (invalidate) chrome.tabs.sendMessage(tab.id, { type: 'lvt:invalidate' }).catch(() => {});
    const { badge, blocked } = await policy(tab);
    const title = badge === 'OFF' ? message('disabled') : badge === 'II' ? message('paused') :
        blocked ? message('excludedBy', blocked) : message('toggle');
    await Promise.all([
        chrome.action.setBadgeText({ tabId: tab.id, text: badge }),
        chrome.action.setTitle({ tabId: tab.id, title })
    ]);
}

async function refreshAll() {
    const tabs = await chrome.tabs.query({});
    // A tab can close between enumeration and updating its action.
    await Promise.allSettled(tabs.map(tab => refreshTab(tab)));
}
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session') return refreshAll();
    for (const key of Object.keys(changes)) {
        if (key.startsWith('paused:')) chrome.tabs.get(Number(key.slice(7))).then(tab => refreshTab(tab)).catch(() => {});
    }
});
chrome.tabs.onUpdated.addListener((id, change, tab) => {
    if (change.status === 'loading') refreshTab(tab, false).catch(() => {});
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

function manageDomains() {
    return chrome.tabs.create({ url: chrome.runtime.getURL('options.html#domains') });
}
chrome.contextMenus.onClicked.addListener(async ({ menuItemId }, tab) => {
    if (menuItemId === 'options') return chrome.runtime.openOptionsPage();
    if (menuItemId === 'manage') return manageDomains();
    if (!tab) return;
    try {
        if (menuItemId === 'pause') {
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
            if (!changed) await manageDomains();
        }
    } catch {
        await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
    }
});
