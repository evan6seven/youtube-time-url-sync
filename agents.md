# Agents Guide

Project: userscript that syncs supported video URLs' `t` parameter with the current playback time.

Key points
- Target: YouTube watch pages and Kick pages matched by the userscript metadata.
- Behavior: Starts with time tracking inactive on load. Toggling tracking active saves each video's playback time to its own `localStorage` entry every 3 seconds (skipping time `0` so ended YouTube live streams do not overwrite saved times; toggling only affects time tracking, not the rest of the script). Clicking the URL button writes the currently selected saved time to `t` via `history.replaceState`.
- UI: The userscript adds a compact control with an emoji-only active/inactive tracking toggle (`🟢` / `⚪`, no text), a formatted saved-time trigger (no raw seconds or count badge) that opens a newest-to-oldest selectable history menu showing when each entry was last updated and a clear-history button, a send-to-URL button, and a close button that also removes `t` from the URL.
- Kick VOD behavior: On `/.../videos/...` pages, the userscript unmutes the player, closes the chat sidebar, and enables theater mode on page load/navigation. The sync button must not toggle chat or theater mode.
- Skips: YouTube Shorts are ignored implicitly because path `/watch` is required; YouTube live streams with DVR are supported.

Dev notes
- Userscript implementation is in `userscript/video-time-url-sync.user.js` (uses a single-integer `@version`; bump with `./scripts/bump-version.mjs`).
- Install URL: `https://raw.githubusercontent.com/evan6seven/youtube-time-url-sync/main/userscript/video-time-url-sync.user.js`
- Keep this project userscript-only; do not add browser extension manifests, background scripts, content scripts, or packaged extension assets.
