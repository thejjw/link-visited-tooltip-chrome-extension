// SPDX-License-Identifier: zlib-acknowledgement
// Copyright (c) 2025 @thejjw

let host, canvas, ctx, statusRegion;
let settings, pendingSettings;
let active, timer;
let x = 0, y = 0;

// Mount before the first authorized lookup, identically for both hits and misses.
function mount() {
    if (!host) {
        host = document.createElement('div');
        host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;contain:strict!important;overflow:clip!important;z-index:2147483647!important';
        const root = host.attachShadow({ mode: 'closed' });
        canvas = document.createElement('canvas');
        canvas.width = 0;
        canvas.style.cssText = 'all:initial;position:fixed;pointer-events:none;margin:0;inset:auto';
        canvas.setAttribute('aria-hidden', 'true');
        ctx = canvas.getContext('2d');
        statusRegion = document.createElement('div');
        statusRegion.setAttribute('role', 'status');
        statusRegion.setAttribute('aria-live', 'polite');
        statusRegion.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
        root.append(canvas, statusRegion);
    }
    if (!host.isConnected) document.documentElement.append(host);
    // A native dialog beats z-index. Enter the top layer before knowing the result.
    canvas.popover = 'manual';
    canvas.showPopover();
}

// Leave dismissed links inactive until a real exit (including across nested children).
function dismiss() {
    clearTimeout(timer);
    if (active) active.dismissed = true;
    if (!canvas) return;
    canvas.width = 0;
    if (canvas.matches(':popover-open')) canvas.hidePopover();
    canvas.removeAttribute('popover');
    statusRegion.replaceChildren();
}
function clear() {
    dismiss();
    active = null;
}
function invalidate() {
    clear();
    settings = pendingSettings = undefined;
    host?.remove();
}
chrome.runtime.onMessage.addListener(request => {
    if (request.type === 'lvt:invalidate') invalidate();
    if (request.type === 'lvt:clear') dismiss();
});
window.addEventListener('pageshow', event => { if (event.persisted) invalidate(); });

// Share the first eligibility check across rapid link transitions. Invalidation drops late grants.
async function eligible() {
    if (settings !== undefined) return settings;
    const pending = pendingSettings ??= chrome.runtime.sendMessage({ type: 'lvt:settings' });
    try {
        const result = await pending;
        if (pending === pendingSettings && !result?.error) settings = result;
        return settings;
    } finally {
        if (pendingSettings === pending) pendingSettings = undefined;
    }
}

// Prefer the requested quadrant, flip at edges and clamp in small frames.
function place(startEdge, endEdge, size, limit, before) {
    const low = startEdge - size - 12;
    const high = endEdge + 12;
    const start = before ? low >= 0 : high + size > limit;
    return Math.max(0, Math.min(limit - size, start ? low : high));
}
function position(width, height) {
    const rect = active.keyboard ? active.node.getBoundingClientRect() : null;
    const side = settings.position;
    const left = rect?.left ?? x;
    canvas.style.left = place(left, left, width, host.clientWidth, side.endsWith('left')) + 'px';
    canvas.style.top = place(rect?.top ?? y, rect?.bottom ?? y, height, host.clientHeight, side.startsWith('top')) + 'px';
}

// No searchable page text. Opt-in keyboard announcements use an accessible name only.
function draw(text) {
    const lines = text.split('\n');
    const font = '14px system-ui';
    ctx.font = font;
    const width = Math.min(host.clientWidth, Math.ceil(Math.max(...lines.map(line => ctx.measureText(line).width))) + 24);
    const height = Math.min(host.clientHeight, lines.length * 20 + 10);
    canvas.width = Math.ceil(width * devicePixelRatio);
    canvas.height = Math.ceil(height * devicePixelRatio);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    position(width, height);
    ctx.scale(devicePixelRatio, devicePixelRatio);
    ctx.fillStyle = settings.background;
    ctx.globalAlpha = settings.tooltip_opacity;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 6);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.font = font;
    ctx.fillStyle = settings.foreground;
    ctx.shadowColor = settings.background;
    ctx.shadowBlur = 3 * devicePixelRatio;
    lines.forEach((line, i) => ctx.fillText(line, 12, 20 + i * 20, width - 24));
    if (active.keyboard && settings.announce) {
        const announcement = document.createElement('span');
        announcement.setAttribute('role', 'img');
        const label = chrome.i18n.getMessage('bookmarked');
        announcement.setAttribute('aria-label', text === '\u2605 ' + label ? label : text.replace('\u2605', label + ','));
        statusRegion.replaceChildren(announcement);
    }
}

function destination(node) {
    try {
        return node.hasAttribute('href') ? new URL(node.getAttribute('href'), node.baseURI).href : null;
    } catch {
        return null;
    }
}
function current(request) {
    return active === request && !request.dismissed && request.node.isConnected && destination(request.node) === request.url &&
        request.node.matches(request.keyboard ? ':focus-within' : ':hover');
}

// Virtual lists can remove or repurpose an anchor without firing mouseout. Never
// automatically look up the replacement URL. Only run this timer while visible.
function watch(request, deadline) {
    timer = setTimeout(() => {
        if (active !== request) return;
        if (!current(request) || performance.now() >= deadline) dismiss();
        else watch(request, deadline);
    }, Math.min(250, deadline - performance.now()));
}
async function lookup(request) {
    try {
        if (!current(request)) return;
        mount();
        const text = await chrome.runtime.sendMessage({ type: 'lvt:lookup', url: request.url, details: request.details });
        if (active !== request || request.dismissed) return;
        if (text === null) return invalidate();
        if (text?.error) return dismiss();
        if (!text || !current(request)) return;
        draw(text);
        const timed = settings.tooltip_autohide_enabled && settings.tooltip_autohide_hide_even_hovering;
        watch(request, timed ? performance.now() + Math.max(1, Math.min(10, settings.tooltip_autohide_secs)) * 1000 : Infinity);
    } catch {
        // Extension updates can invalidate a tab before sendMessage even returns.
        if (active === request) invalidate();
    }
}
async function begin(node, keyboard, details = false) {
    if (settings === null || (node === active?.node && keyboard === active?.keyboard)) return;
    clear();
    if (!node) return;
    const url = destination(node);
    if (!url) return;
    const request = { node, keyboard, url, details };
    active = request;
    try {
        if (!await eligible() || !current(request)) return;
        const delay = keyboard ? 0 : Math.min(2000, Math.max(0, settings.hover_delay));
        if (delay) timer = setTimeout(() => lookup(request), delay);
        else lookup(request);
    } catch {
        if (active === request) invalidate();
    }
}

function pointer(event) {
    if (!event.isTrusted || settings === null) return;
    // Tab scrolling can trigger mouseover under a stationary cursor.
    if (active?.keyboard && x === event.clientX && y === event.clientY) return;
    const movedFromKeyboard = active?.keyboard;
    x = event.clientX;
    y = event.clientY;
    if (event.type === 'mousemove' && !movedFromKeyboard && !event.target.shadowRoot) return;
    const node = event.composedPath().find(el => el instanceof Element && el.matches('a[href],area[href]'));
    begin(node, false, event.shiftKey);
}
document.addEventListener('mouseover', pointer, true);
document.addEventListener('mousemove', pointer, true);
document.addEventListener('mouseout', event => {
    if (!event.isTrusted || !active || active.keyboard) return;
    if (event.relatedTarget instanceof Node && active.node.contains(event.relatedTarget)) return;
    clear();
}, true);

// Script-driven focus() also fires trusted focus events. Follow only real Tab input.
document.addEventListener('keydown', event => {
    if (!event.isTrusted) return;
    if (event.key === 'Escape') dismiss();
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const before = event.composedPath()[0];
    setTimeout(() => {
        let node = document.activeElement;
        while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement;
        if (node !== before) begin(node?.closest('a[href],area[href]'), true);
    }, 0);
}, true);
document.addEventListener('focusout', event => {
    if (event.isTrusted && active?.keyboard) clear();
}, true);
window.addEventListener('blur', clear);
window.addEventListener('pagehide', invalidate);
window.addEventListener('resize', clear);
window.addEventListener('scroll', () => {
    if (!active) return;
    if (active.keyboard) {
        if (canvas?.width) position(canvas.clientWidth, canvas.clientHeight);
    } else if (!active.node.matches(':hover')) clear();
}, true);
