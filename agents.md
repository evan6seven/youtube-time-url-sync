# Agents Guide

Project: userscript that syncs supported video URLs' `t` parameter with the current playback time.

Key points
- Target: YouTube watch pages and Kick pages matched by the userscript metadata.
- Behavior: Starts with time tracking inactive on load. Toggling tracking active saves playback time to a shared `localStorage` key every 3 seconds so a saved time can be applied across videos (toggling only affects time tracking, not the rest of the script). Clicking the URL button writes the saved time from `localStorage` to `t` via `history.replaceState`.
- UI: The userscript adds a compact control with an active/inactive tracking toggle, a formatted saved-time display (no raw seconds), a send-to-URL button, and a close button.
- Kick VOD behavior: On `/.../videos/...` pages, the userscript unmutes the player, closes the chat sidebar, and enables theater mode on page load/navigation. The sync button must not toggle chat or theater mode.
- Skips: YouTube Shorts are ignored implicitly because path `/watch` is required; YouTube live streams with DVR are supported.

Dev notes
- Userscript implementation is in `userscript/video-time-url-sync.user.js`.
- Install URL: `https://raw.githubusercontent.com/evan6seven/youtube-time-url-sync/main/userscript/video-time-url-sync.user.js`
- Keep this project userscript-only; do not add browser extension manifests, background scripts, content scripts, or packaged extension assets.
