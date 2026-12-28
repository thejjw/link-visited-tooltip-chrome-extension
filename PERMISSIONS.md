# Permissions required

## Link Visited Tooltip Extension - Permission

This document provides detailed explanation for each permission requested by the Link Visited Tooltip extension.

---

## Host Permissions

### `<all_urls>`
**Justification:** The extension requests access to all URLs so it can display tooltips on any website you visit. Content scripts must be injected into all pages to detect link hover events and show visit history tooltips. Without this permission, the extension cannot function on user-visited websites.

**Technical necessity:** Content script matches enable hover and keyboard detection. Host access lets the worker check the top-level tab URL against exclusions even for requests from embedded frames, without requesting `tabs`.

---

## API Permissions

### `bookmarks`
**Justification:** Required to show a star on bookmarked links and identify bookmarked links even when they have no retained visits.

**Technical necessity:** Uses `chrome.bookmarks.search()` to query bookmark status for each hovered link.

### `history`
**Justification:** Required to check when links were last visited and calculate "visited X ago" timestamps. This is the core functionality of the extension - showing visit history information.

**Technical necessity:** Uses `chrome.history.getVisits()` to retrieve visit timestamps and calculate elapsed time since last visit.

### `storage`
**Justification:** Required to store user preferences including domain exclusions and enable/disable state. Settings are synced across devices for better user experience.

**Technical necessity:** Uses `chrome.storage.sync` for preferences and exclusions, `chrome.storage.local` for OFF and `chrome.storage.session` for temporary tab pauses. The worker restricts access to trusted extension contexts.

### `contextMenus`
**Justification:** Provides site exclusion, tab pause, exclusion management and options actions on the extension icon.

**Technical necessity:** Uses `chrome.contextMenus.create()` to add options access via right-click menu.

### `tabs`
Removed per Google Chrome Web Store request.