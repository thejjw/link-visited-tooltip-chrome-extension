// SPDX-License-Identifier: zlib-acknowledgement
// Copyright (c) 2025 @thejjw

// Keep the light DOM identical for hits and misses. Canvas avoids searchable text.
const host = document.createElement('div');
host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;contain:strict!important;overflow:clip!important;z-index:2147483647!important';
const canvas = document.createElement('canvas');
canvas.style.cssText = 'all:initial;position:absolute;pointer-events:none';
const root = host.attachShadow({ mode: 'closed' });
root.append(canvas);
const ctx = canvas.getContext('2d');
let settings;
let active;
let timer;
let x = 0, y = 0;

// A request owns its timers and replies only while it is the active object.
function clear() {
    clearTimeout(timer);
    active = null;
    if (canvas.width) canvas.width = 0;
}

// Invalidate pending work immediately, including on batched sync changes.
let revision = 0;
async function loadSettings() {
    const current = ++revision;
    clear();
    settings = null;
    try {
        const [local, sync] = await Promise.all([
            chrome.storage.local.get('lvt_disabled'),
            chrome.storage.sync.get({ tooltip_opacity: 0.2, hover_delay: 0,
                tooltip_autohide_enabled: false, tooltip_autohide_secs: 5,
                tooltip_autohide_hide_even_hovering: false })
        ]);
        if (current === revision && !local.lvt_disabled) settings = sync;
    } catch {
        // Stay disabled if storage or the extension context is unavailable.
    }
}
chrome.storage.onChanged.addListener(loadSettings);
loadSettings();

// Keep the box on screen, flipping to the other side near an edge.
function place(point, size, limit) {
    return Math.max(0, Math.min(limit - size, point + 12 + size <= limit ? point + 12 : point - size - 12));
}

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
    ctx.fillStyle = `rgba(0,0,0,${settings.tooltip_opacity})`;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 6);
    ctx.fill();
    ctx.font = font;
    ctx.fillStyle = 'white';
    ctx.shadowColor = 'black';
    ctx.shadowBlur = 3 * devicePixelRatio;
    lines.forEach((line, i) => ctx.fillText(line, 12, 20 + i * 20, width - 24));
}

function position(width, height) {
    const rect = active.keyboard ? active.node.getBoundingClientRect() : null;
    canvas.style.left = place(rect?.left ?? x, width, host.clientWidth) + 'px';
    canvas.style.top = place(rect?.bottom ?? y, height, host.clientHeight) + 'px';
}

// Resolve HTML, image map and SVG links, including open shadow trees.
function link(event) {
    return event.composedPath().find(node => node instanceof Element && node.matches('a[href],area[href]'));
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

// Keep the link identity until a genuine exit, including across nested children.
function dismiss() {
    if (!active) return;
    clearTimeout(timer);
    active.dismissed = true;
    canvas.width = 0;
}

function autoHide(request) {
    if (!settings.tooltip_autohide_enabled) return;
    timer = setTimeout(() => {
        if (active !== request) return;
        if (settings.tooltip_autohide_hide_even_hovering || !current(request)) dismiss();
        else autoHide(request);
    }, Math.max(1, Math.min(10, settings.tooltip_autohide_secs)) * 1000);
}

async function lookup(request) {
    try {
        if (!current(request)) return;
        const text = await chrome.runtime.sendMessage({ type: 'lvt:lookup', url: request.url, details: request.details });
        if (!text || !current(request)) return;
        draw(text);
        autoHide(request);
    } catch {
        // An update can invalidate the context even before sendMessage returns.
        if (active === request) clear();
    }
}

function begin(node, keyboard, details = false) {
    if (!settings) return;
    if (node === active?.node && keyboard === active?.keyboard) return;
    clear();
    if (!node) return;
    const url = destination(node);
    if (!url) return;
    if (!host.isConnected) document.documentElement.append(host);
    const request = { node, keyboard, url, details };
    active = request;
    const delay = keyboard ? 0 : Math.min(2000, Math.max(0, settings.hover_delay));
    if (delay) timer = setTimeout(() => lookup(request), delay);
    else lookup(request);
}

function pointer(event) {
    if (!event.isTrusted || !settings) return;
    // Tab scrolling can trigger mouseover under a stationary cursor.
    if (active?.keyboard && x === event.clientX && y === event.clientY) return;
    const movedFromKeyboard = active?.keyboard;
    x = event.clientX;
    y = event.clientY;
    // Transitions inside one shadow tree need not bubble to the document.
    if (event.type === 'mousemove' && !movedFromKeyboard && !event.target.shadowRoot) return;
    begin(link(event), false, event.shiftKey);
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
window.addEventListener('pagehide', clear);
window.addEventListener('resize', clear);
window.addEventListener('scroll', () => {
    if (!active) return;
    if (active.keyboard) {
        if (canvas.width) position(canvas.clientWidth, canvas.clientHeight);
    } else if (!active.node.matches(':hover')) clear();
}, true);
