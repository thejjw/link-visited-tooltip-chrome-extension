// SPDX-License-Identifier: zlib-acknowledgement
// Copyright (c) 2025 @thejjw
importScripts('settings.js', 'policy.js');

// Both timestamp and count must describe the same set of retained visits.
function formatVisit(visits, bookmarked, options, details) {
    let last = 0, count = 0;
    for (const visit of visits) {
        if (options.local_only && !visit.isLocal) continue;
        last = Math.max(last, visit.visitTime ?? 0);
        count++;
    }
    if (!last) return bookmarked ? '\u2605 ' + message('bookmarked') : '';
    const minutes = Math.floor((Date.now() - last) / 60000);
    const hours = Math.floor(minutes / 60);
    const unit = (n, key) => message(key + (n === 1 ? 'One' : 'Many'), String(n));
    let elapsed = '';
    if (hours >= 24) elapsed = unit(Math.floor(hours / 24), 'day');
    else if (hours) elapsed = unit(hours, 'hour') + (minutes % 60 ? ', ' + unit(minutes % 60, 'minute') : '');
    else if (minutes > 0) elapsed = unit(minutes, 'minute');
    let text = (bookmarked ? '\u2605 ' : '') + (elapsed ? message('visited', elapsed) : message('justNow'));
    if (details || options.show_timestamp) text += '\n' + new Date(last).toLocaleString(chrome.i18n.getUILanguage());
    if (options.show_count) text += '\n' + unit(count, 'visit');
    return text;
}

// Send only the display preferences or requested display text, never raw records.
async function handle(request, sender) {
    const options = await authorize(sender);
    if (!options) return null;
    if (request.type === 'lvt:settings') {
        const { local_only, show_timestamp, show_count, ...display } = options;
        return display;
    }
    if (typeof request.url !== 'string' || pageHost(request.url) === null) return '';
    const query = { url: new URL(request.url).href };
    // Spanning workers have regular-profile access even for Incognito senders.
    const [visits, bookmarks] = await Promise.all([
        sender.tab.incognito ? [] : chrome.history.getVisits(query).catch(() => null),
        chrome.bookmarks.search(query).catch(() => null)
    ]);
    const bookmarked = !!bookmarks?.length;
    if ((!visits && !bookmarked) || (!bookmarks && !visits?.length)) return { error: true };
    return formatVisit(visits ?? [], bookmarked, options, request.details);
}

// Drop pending and visible results on individual or bulk deletion. Never send URLs
// to tabs or remove the page-visible host in response to a history event.
let clearing;
chrome.history.onVisitRemoved.addListener(() => {
    clearing ??= chrome.tabs.query({}).then(tabs => {
        for (const tab of tabs) if (!tab.incognito) notify(tab, 'lvt:clear');
    }).finally(() => { clearing = undefined; });
    return clearing;
});

chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if (request.type !== 'lvt:lookup' && request.type !== 'lvt:settings') return;
    handle(request, sender).then(respond, () => respond({ error: true }));
    return true;
});
