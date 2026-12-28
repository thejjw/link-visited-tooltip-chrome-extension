# Link Visited Tooltip

A minimal Chrome extension that shows a tooltip when you hover over a link, indicating when you last visited that link.

## Features

- **Simple tooltip:** On hovering any link, a small black tooltip appears near the cursor if you have visited the link before or if it's bookmarked.
- **Visit time:** The tooltip displays how long ago you last visited the link (e.g., "Visited 2 hours, 5 mins ago").
- **Bookmarks:** A star appears automatically for bookmarked links. Bookmark access is required.
- **Visit details:** Hold Shift while moving onto a link for the local date and time. Options can always show this and the number of visits still in Chrome history.
- **Keyboard:** Tab or Shift+Tab to links. Escape dismisses the tooltip. Enable screen reader announcements in Options to expose focused link details to assistive technology.
- **History source:** Include available synced visits by default or limit timestamps and counts to visits from this device.
- **Domain exclusions:** Configure domains where the tooltip should not appear through the options page.
- **Appearance and timing:** The defaults are 20% background opacity and no delay. Try the 65% or 85% presets for more contrast, or a 120 ms hover delay to skip links you pass over. Optional auto-hide dismisses the tooltip after 1–10 seconds even while hovering. Stale links are always dismissed.
- **Customization:** Choose tooltip colors and preferred placement. Options follows the system light or dark theme. English and Korean are available based on Chrome's language.
- **Synced settings:** Preferences and excluded domains sync with Chrome when available. Reset restores tooltip defaults without removing exclusions or changing OFF and paused tabs.
- **Privacy-friendly:** All history and bookmark checks are local.
- **Chrome extension:** Manifest V3 extension.
- **Enable/disable:** Click the extension icon to disable or enable the tooltip feature. When disabled, the icon shows an 'OFF' badge.

## Installation

Requires Chrome 123 or newer.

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
- Right-click the toolbar icon and choose **Disable or enable on this site** to toggle the current hostname, its subdomains and embedded frames. If a parent domain blocks the site, this opens **Manage excluded sites** instead of removing the broader rule.
- **Pause or resume this tab** lasts across navigation until resumed, the tab closes, or the extension or browser restarts. `OFF` means globally disabled, `II` paused, `X` excluded and `!` a failed save. Hover over the toolbar icon for details.
- Export excluded domains as a JSON array. Import merges a list such as `["example.org","app.example.com"]` without removing existing domains. Files must be at most 64 KB and the merged list must fit Chrome sync storage.
- Links inside open shadow trees are supported. The tooltip stays inside its frame. Chrome restricts access on some pages, and file URLs require explicit access.
- Removing any history entry dismisses open tooltips in regular tabs. Move off the link and back to check again. This avoids sending deleted URLs to pages.
- If you allow the extension in Incognito, only bookmark status is shown. Existing site exclusions still apply. Both site and tab menu actions pause or resume the private tab without syncing its hostname. Settings open in a regular window.

## Tests

On Windows with Node 24+, Git and a full clone, run `npm ci`, `npm run browser:install`, then `npm test`. The test command builds and checks `extension.zip` first. Chromium loads the extracted release files in disposable profiles, including an upgrade from the original 1.6.0 release. Test dependencies are not included in the ZIP.

## License
See [LICENSE](LICENSE).

## Attribution

This extension is a minimal, Chrome-focused rewrite inspired by Link Status Redux (Juha Aatrokoski, [Link Status Redux on GitHub](https://github.com/jaatroko/link-status-redux))

---

## Author
- Jaewoo Jeon [@thejjw](https://github.com/thejjw)

If you find this extension helpful, consider supporting its development via GitHub Sponsors (one-time or monthly), or Buy Me a Coffee:

[![Buy Me A Coffee](https://cdn.buymeacoffee.com/buttons/default-yellow.png)](https://www.buymeacoffee.com/thejjw)
