const byId = id => document.getElementById(id);
const domainInput = byId('domain-input');
const slider = byId('transparency-slider');
const controls = {
    tooltip_opacity: slider, hover_delay: byId('delay'),
    tooltip_autohide_enabled: byId('autohide-enabled'), tooltip_autohide_secs: byId('autohide-secs'),
    show_timestamp: byId('timestamp'), show_count: byId('count'), local_only: byId('local'),
    announce: byId('announce'), position: byId('position'),
    foreground: byId('foreground'), background: byId('background')
};
document.documentElement.lang = message('lang');
for (const element of document.querySelectorAll('[data-msg]')) element.textContent = message(element.dataset.msg);
domainInput.setAttribute('aria-label', message('domain'));
byId('version').textContent = 'v' + chrome.runtime.getManifest().version;
let statusTimer;

function feedback(key, error = false) {
    clearTimeout(statusTimer);
    const region = byId('status');
    region.textContent = message(key);
    region.classList.toggle('error', error);
    statusTimer = setTimeout(() => { region.textContent = ''; }, 3000);
}

function preview() {
    const sample = byId('sample');
    const background = controls.background.value;
    sample.style.backgroundColor = background + Math.round(255 * slider.value).toString(16).padStart(2, '0');
    sample.style.color = controls.foreground.value;
    sample.style.textShadow = `0 0 3px ${background}`;
    sample.textContent = '\u2605 ' + message('visited', message('hourMany', '2')) +
        (controls.show_timestamp.checked ? '\n' + new Date(Date.now() - 7200000).toLocaleString(chrome.i18n.getUILanguage()) : '') +
        (controls.show_count.checked ? '\n' + message('visitMany', '3') : '');
    for (const button of document.querySelectorAll('[data-value]')) {
        button.setAttribute('aria-pressed', button.dataset.value === slider.value);
    }
    controls.tooltip_autohide_secs.disabled = !controls.tooltip_autohide_enabled.checked;
}

function renderDomains(domains) {
    const list = byId('exclusions-container');
    byId('no-exclusions').hidden = domains.length !== 0;
    list.replaceChildren();
    for (const domain of domains) {
        const item = document.createElement('div');
        item.className = 'domain-item';
        const label = document.createElement('span');
        label.textContent = domain;
        const remove = document.createElement('button');
        remove.className = 'remove-btn';
        remove.textContent = message('remove');
        remove.setAttribute('aria-label', message('remove') + ' ' + domain);
        remove.onclick = async () => {
            try {
                await editDomains(set => set.delete(domain.toLowerCase()));
                domainInput.focus();
                feedback('saved');
            } catch { feedback('saveError', true); }
        };
        item.append(label, remove);
        list.append(item);
    }
}

// Validate the entire import before merging it with the latest synced list in one write.
async function addDomains(values) {
    const entries = values.map(hostname);
    try {
        const changed = await editDomains(set => {
            const before = set.size;
            for (const entry of entries) set.add(entry);
            return before !== set.size;
        });
        domainInput.value = '';
        domainInput.focus();
        feedback(changed ? 'saved' : 'duplicate');
    } catch { feedback('saveError', true); }
}
document.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    try { await addDomains([domainInput.value]); }
    catch { feedback('invalid', true); }
};
byId('import').onclick = () => byId('file').click();
byId('file').onchange = async event => {
    const [file] = event.target.files;
    if (!file) return;
    event.target.value = '';
    try {
        if (file.size > 65536) throw new RangeError('size');
        const entries = JSON.parse(await file.text());
        if (!Array.isArray(entries)) throw new TypeError('list');
        await addDomains(entries);
    } catch { feedback('invalidImport', true); }
};
byId('export').onclick = async () => {
    try {
        const { domain_exclusions = [] } = await chrome.storage.sync.get('domain_exclusions');
        const a = document.createElement('a');
        a.download = 'link-visited-exclusions.json';
        a.href = URL.createObjectURL(new Blob([JSON.stringify(domain_exclusions, null, 2)], { type: 'application/json' }));
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch { feedback('loadError', true); }
};

async function load() {
    try {
        const values = await chrome.storage.sync.get({ ...preferences, domain_exclusions: [] });
        for (const [key, input] of Object.entries(controls)) {
            if (input.type === 'checkbox') input.checked = values[key];
            else input.value = values[key];
        }
        // Stale links are now dismissed unconditionally. Only show a timed hide as enabled.
        controls.tooltip_autohide_enabled.checked &&= values.tooltip_autohide_hide_even_hovering;
        renderDomains(values.domain_exclusions);
        preview();
    } catch { feedback('loadError', true); }
}
async function save(values) {
    try {
        await chrome.storage.sync.set(values);
        feedback('saved');
    } catch {
        await load();
        feedback('saveError', true);
    }
}
for (const [key, input] of Object.entries(controls)) {
    input.onchange = () => {
        const values = {};
        if (input.type === 'checkbox') values[key] = input.checked;
        else if (input.type === 'range' || input.type === 'number') {
            let value = Number(input.value || preferences[key]);
            if (input.type === 'number') value = Math.round(value);
            values[key] = Math.min(+input.max, Math.max(+input.min, value));
            input.value = values[key];
        } else values[key] = input.value;
        if (key === 'tooltip_autohide_enabled') values.tooltip_autohide_hide_even_hovering = input.checked;
        preview();
        save(values);
    };
}
slider.oninput = controls.background.oninput = controls.foreground.oninput = preview;
for (const button of document.querySelectorAll('[data-value]')) {
    button.onclick = () => {
        slider.value = button.dataset.value;
        slider.onchange();
    };
}
byId('reset').onclick = () => { if (confirm(message('confirmReset'))) save(preferences); };
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'sync') load(); });
load().then(() => { if (location.hash === '#domains') domainInput.focus(); });
