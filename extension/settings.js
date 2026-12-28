// Defaults shared by the trusted options page and service worker only.
const preferences = {
    tooltip_opacity: 0.2, hover_delay: 0, tooltip_autohide_enabled: false,
    tooltip_autohide_secs: 5, tooltip_autohide_hide_even_hovering: false,
    show_timestamp: false, show_count: false, local_only: false, announce: false,
    position: 'auto', background: '#000000', foreground: '#ffffff'
};
const message = (key, values) => chrome.i18n.getMessage(key, values);

// Accept hostnames, not URLs, ports, wildcards or paths. Normalize international names.
function hostname(value) {
    if (typeof value !== 'string') throw new TypeError('domain');
    const raw = value.trim().replace(/\.$/, '');
    if (!/^[\p{L}\p{N}._-]+$/u.test(raw) && !/^\[[a-f\d:]+\]$/i.test(raw)) throw new TypeError('domain');
    const name = new URL('http://' + raw).hostname;
    if (name.length > 253 || (!name.startsWith('[') && !name.split('.').every(label =>
        /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label)))) throw new TypeError('domain');
    return name;
}

// Serialize menu and options edits so concurrent read/modify/write operations cannot lose entries.
function editDomains(change) {
    return navigator.locks.request('domain_exclusions', async () => {
        const { domain_exclusions = [] } = await chrome.storage.sync.get('domain_exclusions');
        // Legacy exclusions may not pass today's import rules; keep them removable.
        const domains = new Set(domain_exclusions.map(domain => domain.toLowerCase()));
        if (change(domains) === false) return false;
        await chrome.storage.sync.set({ domain_exclusions: [...domains] });
        return true;
    });
}
