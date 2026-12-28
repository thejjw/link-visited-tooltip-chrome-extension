# Link Visited Tooltip

A minimal Chrome extension that shows a tooltip when you hover over a link, indicating when you last visited that link.

## Features

- **Simple tooltip:** On hovering any link, a small black tooltip appears near the cursor if you have visited the link before or if it's bookmarked.
- **Visit time:** The tooltip displays how long ago you last visited the link (e.g., "Visited 2 hours, 5 mins ago").
- **Optional bookmark indicator:** Enable **Bookmark star** in Options to allow bookmark access on this device. If stars disappear after upgrading, check this setting. Turning it off revokes access.
- **Visit details:** Hold Shift while moving onto a link for the local date and time. Options can always show this and the number of visits still in Chrome history.
- **Keyboard:** Tab or Shift+Tab to links. Escape dismisses the tooltip. The visual tooltip is not announced by screen readers.
- **Domain exclusions:** Configure domains where the tooltip should not appear through the options page.
- **Appearance and timing:** The defaults are 20% background opacity and no delay. Try the 65% or 85% presets for more contrast, or a 120 ms hover delay to skip links you pass over. Options also supports auto-hide after 1–10 seconds, even while hovering if selected.
- **Synced settings:** User-configured options sync to your Google account when available. The enable/disable toggle stays per-installation.
- **Privacy-friendly:** All history and bookmark checks are local.
- **Chrome extension:** Manifest V3 extension.
- **Enable/disable:** Click the extension icon to disable or enable the tooltip feature. When disabled, the icon shows an 'OFF' badge.

## Installation

1. Download or clone this repository.
2. Go to `chrome://extensions` in your Chrome browser.
3. Enable "Developer mode" (top right).
4. Click "Load unpacked" and select the `extension` folder.

**Alternatively, install from the [Chrome Web Store](https://chromewebstore.google.com/detail/link-visited-tooltip/eknakfmjakcfjkemkanekcakbnjfkbnc)**  
_(Note: The Chrome Web Store version may not always have the latest updates.)_

## Usage

- Hover your mouse over any link on a webpage.
- If you have visited the link before, a tooltip will appear showing when you last visited it.
- If the link is bookmarked, a ★ symbol will appear at the beginning of the tooltip.
- For bookmarked links that haven't been visited, the tooltip shows "★ Bookmarked".
- For links that are both bookmarked and visited, the tooltip shows "★ Visited X ago".
- If you have not visited the link and it's not bookmarked, no tooltip is shown.
- Right-click the toolbar icon and choose **Disable on this site** to exclude the current hostname, its subdomains and embedded frames. Remove the entry in Options to undo. A `!` badge indicates a failed save.
- Links inside open shadow trees are supported. The tooltip stays inside its frame. Chrome restricts access on some pages, and file URLs require explicit access.

## Tests

Run `node --test tests/background.test.cjs` for worker regressions. For the browser checks, install `playwright-core` locally with `npm install --no-save --package-lock=false playwright-core`, run `npx playwright-core install chromium`, then `node --test tests/browser.cjs`. The browser test uses a disposable profile.

## License
See [LICENSE](LICENSE).

## Attribution

This extension is a minimal, Chrome-focused rewrite inspired by Link Status Redux (Juha Aatrokoski, [Link Status Redux on GitHub](https://github.com/jaatroko/link-status-redux))

---

## Author
- Jaewoo Jeon [@thejjw](https://github.com/thejjw)

If you find this extension helpful, consider supporting its development via GitHub Sponsors (one-time or monthly), or Buy Me a Coffee:

[![Buy Me A Coffee](https://cdn.buymeacoffee.com/buttons/default-yellow.png)](https://www.buymeacoffee.com/thejjw)
