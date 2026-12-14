# Video Time URL Sync

Userscript that tracks playback time in `localStorage` while active and lets you send the saved time to the `t` query parameter in supported video URLs.

## How it works
- Runs on YouTube and Kick pages through a userscript manager.
- Adds a compact floating control with an emoji-only active/inactive tracking toggle (`🟢` / `⚪`), a clickable formatted saved-time button with a history menu, a button to send the selected saved time to the URL bar, and a close button.
- Time tracking starts **inactive** when the script loads (and resets to inactive when navigating to a different video). Toggling active/inactive only controls time tracking—it does not disable the rest of the script.
- While tracking is **active**, each video's playback time is saved to its own `localStorage` entry immediately and updated every 3 seconds (ignoring playback time `0` so ended YouTube live streams do not overwrite saved times).
- Clicking the saved time opens a history menu of saved timecodes across videos, sorted from newest to oldest with each entry's last-updated time, plus a **Clear history** button. Selecting any entry sets it as the active timecode for the **URL** button.
- Clicking the **URL** button writes the currently selected saved time to the URL's `t` param in-place via `history.replaceState`.
- Clicking the close (×) button stops tracking, removes the URL's `t` parameter, and hides the control until the page is reloaded.
- On YouTube watch and live pages with live chat, it closes the side chat on page load. If you reopen chat manually, it stays open.
- On Kick VOD pages, it also unmutes the player, closes the chat sidebar, and enables theater mode on page load.

## Install
1. Install a userscript manager such as Violentmonkey, Tampermonkey, or Greasemonkey.
2. Open the userscript URL:
   `https://raw.githubusercontent.com/evan6seven/youtube-time-url-sync/main/userscript/video-time-url-sync.user.js`
3. Confirm the install in your userscript manager.
4. Navigate to a supported page. Use the toggle button to start or stop 3-second time tracking, and click **URL** to send the saved time to the URL bar.

## Notes
- YouTube support is limited to standard `/watch` pages, including live streams with DVR. Shorts are ignored.
- Kick support targets VOD pages and channel pages with an active HTML5 video player.
- The userscript lives at `userscript/video-time-url-sync.user.js`.

## License
MIT License. See `LICENSE` for details.
