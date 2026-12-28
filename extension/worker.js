// SPDX-License-Identifier: zlib-acknowledgement
// Copyright (c) 2025 @thejjw

// Undefined means enabled. Never overwrite a saved OFF on install or upgrade.
async function refreshBadge() {
    const { lvt_disabled } = await chrome.storage.local.get('lvt_disabled');
    await chrome.action.setBadgeText({ text: lvt_disabled ? 'OFF' : '' });
    if (lvt_disabled) await chrome.action.setBadgeBackgroundColor({ color: '#d00' });
}

refreshBadge();
chrome.runtime.onInstalled.addListener(async () => {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({ id: 'lvt-options', title: 'Options', contexts: ['action'] });
    chrome.contextMenus.create({
        id: 'lvt-disable-site', title: 'Disable on this site', contexts: ['action'],
        documentUrlPatterns: ['http://*/*', 'https://*/*']
    });
});
// Revocation also invalidates visible and in-flight results in existing tabs.
chrome.permissions.onRemoved.addListener(({ permissions }) => {
    if (permissions.includes('bookmarks')) chrome.storage.local.set({ bookmark_revoked: Date.now() });
});
chrome.action.onClicked.addListener(async () => {
    const { lvt_disabled } = await chrome.storage.local.get('lvt_disabled');
    await chrome.storage.local.set({ lvt_disabled: !lvt_disabled });
    await refreshBadge();
});

// Treat a DNS root dot as equivalent; do not match unrelated suffixes.
function excluded(host, domains) {
    host = host.toLowerCase().replace(/\.$/, '');
    return domains.some(domain => {
        const name = domain.toLowerCase();
        return host === name || host.endsWith('.' + name);
    });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === 'lvt-options') return chrome.runtime.openOptionsPage();
    if (info.menuItemId !== 'lvt-disable-site' || !tab?.url) return;
    const page = new URL(tab.url);
    if (!['http:', 'https:'].includes(page.protocol)) return;
    const host = page.hostname.replace(/\.$/, '');
    try {
        const { domain_exclusions = [] } = await chrome.storage.sync.get('domain_exclusions');
        if (host && !excluded(host, domain_exclusions)) {
            await chrome.storage.sync.set({ domain_exclusions: [...domain_exclusions, host] });
        }
        await chrome.action.setBadgeText({ tabId: tab.id, text: null });
    } catch {
        await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
    }
});

// Only accept browser-supplied frame identities, including inherited about:blank origins.
function allowedPage(value, domains) {
    const page = new URL(value);
    return ['http:', 'https:', 'file:'].includes(page.protocol) && !excluded(page.hostname, domains);
}

// Keep raw history records in the worker. Only return the requested display lines.
function formatVisit(visits, bookmarked, options, details) {
    let last = 0;
    for (const visit of visits) last = Math.max(last, visit.visitTime ?? 0);
    if (!last) return bookmarked ? '\u2605 Bookmarked' : '';
    const minutes = Math.floor((Date.now() - last) / 60000);
    const hours = Math.floor(minutes / 60);
    const unit = (n, label) => `${n} ${label}${n === 1 ? '' : 's'}`;
    let when = 'just now';
    if (hours >= 24) when = unit(Math.floor(hours / 24), 'day') + ' ago';
    else if (hours) when = unit(hours, 'hour') + (minutes % 60 ? ', ' + unit(minutes % 60, 'min') : '') + ' ago';
    else if (minutes > 0) when = unit(minutes, 'min') + ' ago';
    let text = (bookmarked ? '\u2605 ' : '') + 'Visited ' + when;
    if (details || options.show_timestamp) text += '\n' + new Date(last).toLocaleString();
    if (options.show_count) text += '\n' + unit(visits.length, 'visit');
    return text;
}

// Permission may disappear while a query is running.
async function hasBookmark(query) {
    if (!chrome.bookmarks) return false;
    try {
        return (await chrome.bookmarks.search(query)).length > 0;
    } catch {
        return false;
    }
}

// Fail closed before calling either privileged API, even if a content script is stale.
async function lookup(message, sender) {
    if (!sender.tab?.url || !sender.url || typeof message.url !== 'string') return '';
    const url = new URL(message.url);
    if (!['http:', 'https:', 'file:'].includes(url.protocol)) return '';
    const [local, options] = await Promise.all([
        chrome.storage.local.get('lvt_disabled'),
        chrome.storage.sync.get(['domain_exclusions', 'show_timestamp', 'show_count'])
    ]);
    const { domain_exclusions = [] } = options;
    const frame = sender.url.startsWith('about:') ? sender.origin : sender.url;
    if (local.lvt_disabled || !allowedPage(sender.tab.url, domain_exclusions) ||
        !allowedPage(frame, domain_exclusions)) return '';
    const query = { url: url.href };
    // A history API failure must not discard a successful bookmark match.
    const [visits, bookmarked] = await Promise.all([
        chrome.history.getVisits(query).catch(() => []),
        hasBookmark(query)
    ]);
    return formatVisit(visits, bookmarked, options, message.details);
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type !== 'lvt:lookup') return;
    lookup(message, sender).then(respond, () => respond(''));
    return true;
});
