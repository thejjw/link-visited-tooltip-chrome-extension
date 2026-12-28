// The manifest and Chrome's permission store are authoritative for this device.
const byId = id => document.getElementById(id);
const bookmarks = byId('bookmarks');
const permission = { permissions: ['bookmarks'] };
const slider = byId('transparency-slider');
const domainInput = byId('domain-input');
const controls = {
    tooltip_opacity: slider,
    tooltip_autohide_enabled: byId('autohide-enabled'),
    tooltip_autohide_secs: byId('autohide-secs'),
    tooltip_autohide_hide_even_hovering: byId('autohide-hide-even-hovering'),
    hover_delay: byId('delay'),
    show_timestamp: byId('timestamp'),
    show_count: byId('count')
};
let statusTimer;

// Replace previous feedback, including its dismissal timer.
function status(message, error = false) {
    clearTimeout(statusTimer);
    byId('status').textContent = message;
    byId('status').className = 'status ' + (error ? 'error' : 'success');
    statusTimer = setTimeout(() => {
        byId('status').textContent = '';
        byId('status').className = 'status';
    }, 3000);
}

function preview() {
    const sample = document.querySelector('.tooltip-sample');
    sample.style.backgroundColor = `rgba(0,0,0,${slider.value})`;
    sample.textContent = (bookmarks.checked ? '\u2605 ' : '') + 'Visited 2 hours ago' +
        (controls.show_timestamp.checked ? '\n' + new Date(Date.now() - 7200000).toLocaleString() : '') +
        (controls.show_count.checked ? '\n3 visits' : '');
    for (const button of document.querySelectorAll('.preset-btn')) {
        const selected = button.dataset.value === slider.value;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', selected);
    }
    const disabled = !controls.tooltip_autohide_enabled.checked;
    controls.tooltip_autohide_secs.disabled = disabled;
    controls.tooltip_autohide_hide_even_hovering.disabled = disabled;
    byId('autohide-controls').classList.toggle('disabled', disabled);
}

async function refreshPermission() {
    bookmarks.checked = await chrome.permissions.contains(permission);
    bookmarks.disabled = false;
    preview();
}
bookmarks.onchange = async () => {
    bookmarks.disabled = true;
    try {
        // Keep the request inside the original user gesture.
        if (bookmarks.checked) await chrome.permissions.request(permission);
        else await chrome.permissions.remove(permission);
    } catch {
        status('Could not change bookmark access', true);
    } finally {
        await refreshPermission();
    }
};
chrome.permissions.onAdded.addListener(refreshPermission);
chrome.permissions.onRemoved.addListener(refreshPermission);

function renderDomains(domains) {
    const list = byId('exclusions-container');
    const empty = byId('no-exclusions');
    empty.hidden = domains.length !== 0;
    list.replaceChildren(empty);
    for (const domain of domains) {
        const item = document.createElement('div');
        item.className = 'domain-item';
        const label = document.createElement('span');
        label.className = 'domain-text';
        label.textContent = domain;
        const remove = document.createElement('button');
        remove.className = 'remove-btn';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', `Remove ${domain}`);
        remove.onclick = () => changeDomain(domain, false);
        item.append(label, remove);
        list.append(item);
    }
}

// Read the latest list, including entries added from the toolbar menu.
async function changeDomain(domain, add) {
    try {
        const { domain_exclusions: domains = [] } = await chrome.storage.sync.get('domain_exclusions');
        if (add && domains.some(name => name.toLowerCase() === domain)) return status('Already excluded', true);
        await chrome.storage.sync.set({ domain_exclusions: add ? [...domains, domain] : domains.filter(d => d !== domain) });
        if (add) {
            domainInput.value = '';
            byId('add-btn').disabled = true;
        }
        domainInput.focus();
        status('Exclusions saved');
    } catch {
        status('Could not save exclusions', true);
    }
}
byId('add-btn').disabled = true;
domainInput.oninput = () => { byId('add-btn').disabled = !domainInput.value.trim(); };
domainInput.onkeydown = event => { if (event.key === 'Enter') byId('add-btn').click(); };
byId('add-btn').onclick = () => {
    const domain = domainInput.value.trim().toLowerCase().replace(/\.$/, '');
    if (!domain.split('.').every(label => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
        return status('Enter a domain such as example.com', true);
    }
    changeDomain(domain, true);
};

function apply(values) {
    for (const [key, input] of Object.entries(controls)) {
        if (!(key in values)) continue;
        if (input.type === 'checkbox') input.checked = values[key] ?? input.defaultChecked;
        else input.value = values[key] ?? input.defaultValue;
    }
    if ('domain_exclusions' in values) renderDomains(values.domain_exclusions ?? []);
    preview();
}

for (const [key, input] of Object.entries(controls)) {
    input.onchange = async () => {
        const value = input.type === 'checkbox' ? input.checked :
            Math.min(+input.max, Math.max(+input.min, Number(input.value || input.defaultValue)));
        apply({ [key]: value });
        try {
            await chrome.storage.sync.set({ [key]: value });
            status('Settings saved');
        } catch {
            status('Could not save settings', true);
            apply(await chrome.storage.sync.get({ [key]: null }));
        }
    };
}
slider.oninput = preview;
for (const button of document.querySelectorAll('.preset-btn')) {
    button.onclick = () => {
        slider.value = button.dataset.value;
        slider.onchange();
    };
}
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync') apply(Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.newValue])));
});
byId('version').textContent = 'v' + chrome.runtime.getManifest().version;
byId('storage-type').textContent = 'Preferences sync with Chrome when available. Bookmark access is local to this device.';
refreshPermission();
chrome.storage.sync.get(null).then(apply, () => status('Could not load settings', true));
