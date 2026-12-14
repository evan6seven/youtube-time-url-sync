// ==UserScript==
// @name         Video Time URL Sync
// @namespace    https://github.com/evan6seven/youtube-time-url-sync
// @version      2
// @description  Tracks per-video playback time in localStorage with a selectable history menu and sends saved times to the URL's t= parameter.
// @author       evfrenkel
// @match        *://youtube.com/*
// @match        *://*.youtube.com/*
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @include      https://youtube.com/watch*
// @include      https://www.youtube.com/watch*
// @include      https://m.youtube.com/watch*
// @include      https://www.youtube.com/live_chat*
// @match        *://kick.com/*
// @match        *://*.kick.com/*
// @run-at       document-idle
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/evan6seven/youtube-time-url-sync/main/userscript/video-time-url-sync.user.js
// @updateURL    https://raw.githubusercontent.com/evan6seven/youtube-time-url-sync/main/userscript/video-time-url-sync.user.js
// ==/UserScript==

(() => {
  "use strict";

  const isYouTubeHost = (hostname) =>
    hostname === "youtube.com" || hostname.endsWith(".youtube.com");

  const isKickHost = (hostname) =>
    hostname === "kick.com" || hostname.endsWith(".kick.com");

  const isKickSyncablePath = (pathname) =>
    /^\/video\/[^/]+\/?$/.test(pathname) ||
    /^\/[^/]+\/videos\/[^/]+\/?$/.test(pathname) ||
    /^\/[^/]+\/?$/.test(pathname);

  const isKickVideosPath = (pathname) => /^\/[^/]+\/videos\/[^/]+\/?$/.test(pathname);

  const isYouTubeLiveChatPage = (pathname) =>
    pathname === "/watch" || /^\/live\/[^/]+\/?$/.test(pathname);

  const isYouTubeLiveChatFrame = () =>
    isYouTubeHost(window.location.hostname) && window.location.pathname === "/live_chat";

  const isSyncablePage = () => {
    const { hostname, pathname } = window.location;

    if (isYouTubeHost(hostname)) {
      return pathname === "/watch";
    }

    if (isKickHost(hostname)) {
      return isKickSyncablePath(pathname);
    }

    return false;
  };

  const getVideoElement = () => {
    if (isYouTubeHost(window.location.hostname)) {
      return document.querySelector("video.html5-main-video");
    }

    if (isKickHost(window.location.hostname)) {
      return document.querySelector("video");
    }

    return null;
  };

  const nativePushState = History.prototype.pushState;
  const nativeReplaceState = History.prototype.replaceState;
  const kickVodActions = new Map();
  const youTubeLiveChatActions = new Map();
  const youTubeLiveChatCloseRequestType = "video-time-url-sync:youtube-chat-close-request";
  const youTubeLiveChatCloseResponseType = "video-time-url-sync:youtube-chat-close-response";
  const log = (...args) => console.info("[Video Time URL Sync]", ...args);
  log("loaded", {
    href: window.location.href,
    hostname: window.location.hostname,
    pathname: window.location.pathname,
  });

  const findYouTubeLiveChatFrameCloseButton = () => {
    const closeButtonContainer = document.getElementById("close-button");
    if (!(closeButtonContainer instanceof HTMLElement)) return null;

    const closeButton = closeButtonContainer.querySelector("button") ?? closeButtonContainer;
    if (!(closeButton instanceof HTMLElement)) return null;

    const rect = closeButton.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return closeButton;

    return null;
  };

  const closeYouTubeLiveChatFrame = (attempt = 1) => {
    const closeButton = findYouTubeLiveChatFrameCloseButton();

    log("looked for YouTube live chat frame close button", {
      attempt,
      found: Boolean(closeButton),
    });

    if (closeButton) {
      closeButton.click();
      log("clicked YouTube live chat frame close button");
      return;
    }

    if (attempt >= 20) {
      log("gave up looking for YouTube live chat frame close button", { attempts: attempt });
      return;
    }

    window.setTimeout(() => closeYouTubeLiveChatFrame(attempt + 1), 1000);
  };

  const requestYouTubeLiveChatFrameClose = () => {
    const requestId = `${Date.now()}-${Math.random()}`;
    const videoId = new URLSearchParams(window.location.search).get("v");
    let settled = false;

    const handleResponse = (event) => {
      if (event.source !== window.top || !event.data || event.data.type !== youTubeLiveChatCloseResponseType) {
        return;
      }

      if (event.data.requestId !== requestId) return;

      try {
        if (!isYouTubeHost(new URL(event.origin).hostname)) return;
      } catch {
        return;
      }

      settled = true;
      window.removeEventListener("message", handleResponse);

      if (event.data.shouldClose) {
        log("received permission to close the initial YouTube live chat frame");
        window.setTimeout(() => closeYouTubeLiveChatFrame(), 1000);
      } else {
        log("keeping manually reopened YouTube live chat open");
      }
    };

    const sendRequest = (attempt = 1) => {
      if (settled) return;

      window.top.postMessage({
        type: youTubeLiveChatCloseRequestType,
        requestId,
        videoId,
      }, "*");

      if (attempt >= 20) {
        window.removeEventListener("message", handleResponse);
        log("gave up asking the YouTube page whether to close live chat", { attempts: attempt });
        return;
      }

      window.setTimeout(() => sendRequest(attempt + 1), 500);
    };

    window.addEventListener("message", handleResponse);
    sendRequest();
  };

  if (window.top !== window.self) {
    if (isYouTubeLiveChatFrame()) {
      log("loaded YouTube live chat frame");
      requestYouTubeLiveChatFrameClose();
      return;
    }

    log("skipping frame", {
      href: window.location.href,
      hostname: window.location.hostname,
      pathname: window.location.pathname,
    });
    return;
  }

  const pageInteractionDelay = () => 1300 + Math.floor(Math.random() * 701);

  const formatSeconds = (seconds) => {
    if (!Number.isFinite(seconds) || seconds < 0) {
      return "none";
    }

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = seconds % 60;

    if (hours > 0) {
      return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
    }

    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
  };

  const STORAGE_KEY_PREFIX = "video-time-url-sync:time:";
  const LEGACY_SAVED_TIME_STORAGE_KEY = "video-time-url-sync:saved-time";
  const TRACKING_INTERVAL_MS = 3000;

  const getVideoKey = () => {
    const { hostname, pathname, search } = window.location;

    if (isYouTubeHost(hostname)) {
      if (pathname !== "/watch") return null;
      const videoId = new URLSearchParams(search).get("v");
      return videoId ? `youtube:${videoId}` : null;
    }

    if (isKickHost(hostname)) {
      if (!isKickSyncablePath(pathname)) return null;
      const normalizedPath = pathname.replace(/\/+$/, "") || "/";
      return `kick:${normalizedPath}`;
    }

    return null;
  };

  const getStorageKeyForVideo = (videoKey) =>
    videoKey ? `${STORAGE_KEY_PREFIX}${videoKey}` : null;

  const getVideoTitle = () => {
    const { hostname } = window.location;

    if (isYouTubeHost(hostname)) {
      const headingTitle = document
        .querySelector("h1.ytd-watch-metadata yt-formatted-string")
        ?.textContent?.trim();
      if (headingTitle) return headingTitle;

      const documentTitle = document.title
        .replace(/^\(\d+\)\s*/, "")
        .replace(/\s*-\s*YouTube\s*$/i, "")
        .trim();
      return /^youtube$/i.test(documentTitle) ? "" : documentTitle;
    }

    if (isKickHost(hostname)) {
      const documentTitle = document.title
        .replace(/\s*[|\-–]\s*Kick\s*$/i, "")
        .trim();
      return /^kick$/i.test(documentTitle) ? "" : documentTitle;
    }

    return "";
  };

  const getFallbackVideoLabel = (videoKey) => {
    if (!videoKey) return "Unknown video";
    if (videoKey.startsWith("youtube:")) {
      return `YouTube · ${videoKey.slice("youtube:".length)}`;
    }
    if (videoKey.startsWith("kick:")) {
      return `Kick · ${videoKey.slice("kick:".length)}`;
    }
    return videoKey;
  };

  const formatLastUpdated = (updatedAt, now = Date.now()) => {
    if (!Number.isFinite(updatedAt) || updatedAt <= 0) {
      return "Unknown";
    }

    const diffMs = Math.max(0, now - updatedAt);
    const diffSeconds = Math.floor(diffMs / 1000);
    if (diffSeconds < 10) return "Just now";
    if (diffSeconds < 60) return `${diffSeconds}s ago`;

    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) return `${diffMinutes}m ago`;

    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}h ago`;

    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;

    return new Date(updatedAt).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  const formatExactTimestamp = (updatedAt) => {
    if (!Number.isFinite(updatedAt) || updatedAt <= 0) {
      return "Last updated: unknown";
    }

    return `Last updated: ${new Date(updatedAt).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    })}`;
  };

  const parseSavedEntry = (videoKey, rawValue) => {
    if (!videoKey || typeof rawValue !== "string") return null;
    const trimmed = rawValue.trim();
    if (!trimmed) return null;

    if (/^\d+$/.test(trimmed)) {
      const seconds = Number.parseInt(trimmed, 10);
      if (!Number.isFinite(seconds) || seconds <= 0) return null;
      return {
        videoKey,
        seconds,
        updatedAt: 0,
        title: "",
      };
    }

    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== "object") return null;

      const seconds = Math.floor(Number(parsed.seconds));
      if (!Number.isFinite(seconds) || seconds <= 0) return null;

      const updatedAtRaw = Number(parsed.updatedAt);
      const updatedAt = Number.isFinite(updatedAtRaw) && updatedAtRaw > 0
        ? Math.floor(updatedAtRaw)
        : 0;
      const title = typeof parsed.title === "string" ? parsed.title.trim() : "";

      return {
        videoKey,
        seconds,
        updatedAt,
        title,
      };
    } catch {
      return null;
    }
  };

  const getSavedEntry = (videoKey) => {
    const storageKey = getStorageKeyForVideo(videoKey);
    if (!storageKey) return null;

    try {
      return parseSavedEntry(videoKey, window.localStorage.getItem(storageKey));
    } catch (error) {
      log("failed to read saved time from localStorage", error);
      return null;
    }
  };

  const getSavedHistoryEntries = () => {
    const entries = [];

    try {
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (!key || !key.startsWith(STORAGE_KEY_PREFIX)) continue;

        const videoKey = key.slice(STORAGE_KEY_PREFIX.length);
        const entry = parseSavedEntry(videoKey, window.localStorage.getItem(key));
        if (entry) {
          entries.push(entry);
        }
      }
    } catch (error) {
      log("failed to read saved history from localStorage", error);
      return [];
    }

    entries.sort((a, b) => {
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
      return a.videoKey.localeCompare(b.videoKey);
    });

    return entries;
  };

  const clearSavedHistory = () => {
    try {
      const keysToRemove = [];
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (key && (key.startsWith(STORAGE_KEY_PREFIX) || key === LEGACY_SAVED_TIME_STORAGE_KEY)) {
          keysToRemove.push(key);
        }
      }

      for (const key of keysToRemove) {
        window.localStorage.removeItem(key);
      }

      return true;
    } catch (error) {
      log("failed to clear saved history from localStorage", error);
      return false;
    }
  };

  const getActiveSavedEntry = (historyEntries = getSavedHistoryEntries()) => {
    if (selectedVideoKey) {
      const selected = historyEntries.find((entry) => entry.videoKey === selectedVideoKey);
      if (selected) return selected;
    }

    const videoKey = getVideoKey();
    if (videoKey) {
      const current = historyEntries.find((entry) => entry.videoKey === videoKey);
      if (current) return current;
    }

    return null;
  };

  const saveCurrentPlaybackTime = () => {
    if (!isSyncablePage()) return false;
    const videoKey = getVideoKey();
    const storageKey = getStorageKeyForVideo(videoKey);
    if (!videoKey || !storageKey) return false;

    const video = getVideoElement();
    if (!video) return false;
    if (!Number.isFinite(video.currentTime) || video.currentTime <= 0) return false;

    const seconds = Math.floor(video.currentTime);
    if (seconds <= 0) return false;

    const title = getVideoTitle();

    try {
      const existing = getSavedEntry(videoKey);
      if (existing && existing.seconds === seconds) {
        if (!existing.title && title) {
          window.localStorage.setItem(storageKey, JSON.stringify({
            seconds: existing.seconds,
            updatedAt: existing.updatedAt || Date.now(),
            title,
          }));
          return true;
        }
        return false;
      }

      const entry = {
        seconds,
        updatedAt: Date.now(),
        title: title || existing?.title || "",
      };
      window.localStorage.setItem(storageKey, JSON.stringify(entry));
      selectedVideoKey = videoKey;
      return true;
    } catch (error) {
      log("failed to save time to localStorage", error);
      return false;
    }
  };

  const clearUrlTimeParam = () => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("t")) return false;

    url.searchParams.delete("t");
    nativeReplaceState.call(history, history.state, "", `${url.pathname}${url.search}${url.hash}`);
    return true;
  };

  const sendSavedTimeToUrl = () => {
    if (!isSyncablePage()) return false;
    const activeEntry = getActiveSavedEntry();
    if (!activeEntry) return false;

    const { seconds } = activeEntry;
    const url = new URL(window.location.href);
    const existing = parseInt(url.searchParams.get("t"), 10);
    if (Number.isFinite(existing) && existing === seconds) return true;

    url.searchParams.set("t", String(seconds));
    nativeReplaceState.call(history, history.state, "", `${url.pathname}${url.search}${url.hash}`);
    return true;
  };

  const getKickVodActionState = () => {
    const key = window.location.pathname;
    const state = kickVodActions.get(key) ?? {
      chatClosed: false,
      lastChatCloseClick: 0,
      lastUnmuteClick: 0,
      pendingChatClose: false,
      pendingTheaterMode: false,
      pendingUnmute: false,
      theaterMode: false,
    };
    kickVodActions.set(key, state);
    return state;
  };

  const getYouTubeLiveChatActionState = () => {
    const key = `${window.location.pathname}?${new URLSearchParams(window.location.search).get("v") ?? ""}`;
    const state = youTubeLiveChatActions.get(key) ?? {
      approvedFrameCloseRequestId: null,
      frameCloseRequested: false,
      frameCloseLogged: false,
      staleStyleRemoved: false,
    };
    youTubeLiveChatActions.set(key, state);
    return state;
  };

  const handleYouTubeLiveChatCloseRequest = (event) => {
    if (!event.data || event.data.type !== youTubeLiveChatCloseRequestType) return;

    try {
      if (!isYouTubeHost(new URL(event.origin).hostname)) return;
    } catch {
      return;
    }

    const currentVideoId = new URLSearchParams(window.location.search).get("v")
      ?? window.location.pathname.match(/^\/live\/([^/]+)\/?$/)?.[1]
      ?? null;

    if (!currentVideoId || event.data.videoId !== currentVideoId) return;

    const state = getYouTubeLiveChatActionState();
    if (!state.frameCloseRequested) {
      state.frameCloseRequested = true;
      state.approvedFrameCloseRequestId = event.data.requestId;
    }

    event.source?.postMessage({
      type: youTubeLiveChatCloseResponseType,
      requestId: event.data.requestId,
      shouldClose: state.approvedFrameCloseRequestId === event.data.requestId,
    }, event.origin);
  };

  window.addEventListener("message", handleYouTubeLiveChatCloseRequest);

  const removeStaleYouTubeLiveChatStyle = (state) => {
    if (state.staleStyleRemoved) return;

    document.getElementById("video-time-url-sync-youtube-chat-style")?.remove();
    state.staleStyleRemoved = true;
  };

  const closeYouTubeLiveChat = () => {
    if (!isYouTubeHost(window.location.hostname) || !isYouTubeLiveChatPage(window.location.pathname)) return;

    const state = getYouTubeLiveChatActionState();
    removeStaleYouTubeLiveChatStyle(state);

    if (!state.frameCloseLogged) {
      state.frameCloseLogged = true;
      log("waiting for YouTube live chat frame to close itself");
    }
  };

  const findKickChatCloseControl = () => {
    const controls = document.querySelectorAll('button, [role="button"]');

    for (const control of controls) {
      if (control.textContent?.trim() === "Chat") continue;

      const closeChatPath = control.querySelector('path[d^="M23.2095 18.3328"]');
      if (closeChatPath) return control;
    }

    return null;
  };

  const getKickChatStateRoot = () => {
    const chatRoom = document.querySelector("#channel-chatroom");
    const chatStateRoot = chatRoom?.closest?.("[data-chat]");
    if (chatStateRoot) return chatStateRoot;

    return document.querySelector("[data-chat]");
  };

  const getKickChatSignals = () => {
    const chatStateRoot = getKickChatStateRoot();
    const dataChat = chatStateRoot?.getAttribute("data-chat") ?? null;

    return {
      chatStateRoot,
      dataChat,
      isOpen: dataChat === "true",
    };
  };

  const findKickChatCloseControlForOpenSidebar = () => {
    return findKickChatCloseControl();
  };

  const clickKickVolumeControl = (video) => {
    const rect = video.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    const clientX = rect.left + 72;
    const clientY = rect.bottom - 23;
    const mouseMove = new MouseEvent("mousemove", { bubbles: true, clientX, clientY });

    video.dispatchEvent(mouseMove);
    document.dispatchEvent(mouseMove);

    const clickButtonAtPoint = () => {
      if (!video.muted) return true;
      const target = document.elementFromPoint(clientX, clientY);
      const volumeButton = target?.closest?.("button");
      if (!volumeButton) return false;

      volumeButton.click();
      return true;
    };

    if (clickButtonAtPoint()) return true;

    window.setTimeout(clickButtonAtPoint, 100);
    return true;
  };

  const clickKickVodPlayerControls = () => {
    if (!isKickHost(window.location.hostname) || !isKickVideosPath(window.location.pathname)) return;

    const state = getKickVodActionState();

    if (state.pendingTheaterMode || state.pendingChatClose || state.pendingUnmute) return;

    const video = getVideoElement();
    if (video?.muted && Date.now() - state.lastUnmuteClick > 1000) {
      state.pendingUnmute = true;
      const delay = pageInteractionDelay();
      log("scheduled Kick volume control click", { delay });

      window.setTimeout(() => {
        state.pendingUnmute = false;
        const delayedVideo = getVideoElement();
        if (delayedVideo?.muted && clickKickVolumeControl(delayedVideo)) {
          state.lastUnmuteClick = Date.now();
          log("clicked Kick volume control");
        }
        clickKickVodPlayerControls();
      }, delay);
      return;
    }

    if (!state.theaterMode) {
      const theaterModeButton = document.querySelector('[data-testid="video-player-theatre-mode"]');
      if (theaterModeButton instanceof HTMLElement) {
        state.pendingTheaterMode = true;
        const delay = pageInteractionDelay();
        log("scheduled Kick theater mode control click", { delay });

        window.setTimeout(() => {
          state.pendingTheaterMode = false;
          if (state.theaterMode) {
            clickKickVodPlayerControls();
            return;
          }

          const delayedTheaterModeButton = document.querySelector('[data-testid="video-player-theatre-mode"]');
          if (delayedTheaterModeButton instanceof HTMLElement) {
            delayedTheaterModeButton.click();
            state.theaterMode = true;
            log("clicked Kick theater mode control");
          }

          clickKickVodPlayerControls();
        }, delay);
        return;
      }
    }

    if (!state.chatClosed) {
      const chatSignals = getKickChatSignals();
      if (chatSignals.dataChat === null) {
        log("Kick chat data-chat state not found");
      } else if (!chatSignals.isOpen) {
        state.chatClosed = true;
        log("Kick chat sidebar already closed", {
          dataChat: chatSignals.dataChat,
        });
      } else if (Date.now() - state.lastChatCloseClick > 1000) {
        const chatCloseControl = findKickChatCloseControlForOpenSidebar();
        if (!chatCloseControl) {
          log("Kick chat sidebar open, but close control not found", {
            dataChat: chatSignals.dataChat,
          });
        } else {
          state.pendingChatClose = true;
          const delay = pageInteractionDelay();
          log("scheduled Kick chat close control click", {
            dataChat: chatSignals.dataChat,
            delay,
          });

          window.setTimeout(() => {
            state.pendingChatClose = false;
            const delayedChatSignals = getKickChatSignals();
            if (!delayedChatSignals.isOpen) {
              state.chatClosed = true;
              log("Kick chat sidebar already closed before delayed click", {
                dataChat: delayedChatSignals.dataChat,
              });
              clickKickVodPlayerControls();
              return;
            }

            const delayedChatCloseControl = findKickChatCloseControlForOpenSidebar();
            if (!delayedChatCloseControl) {
              log("Kick chat sidebar open after delay, but close control not found", {
                dataChat: delayedChatSignals.dataChat,
              });
              clickKickVodPlayerControls();
              return;
            }

            delayedChatCloseControl.click();
            state.lastChatCloseClick = Date.now();
            log("clicked Kick chat close control", {
              dataChat: delayedChatSignals.dataChat,
            });

            window.setTimeout(() => {
              const updatedChatSignals = getKickChatSignals();
              if (!updatedChatSignals.isOpen) {
                state.chatClosed = true;
                log("Kick chat sidebar closed", {
                  dataChat: updatedChatSignals.dataChat,
                });
              } else {
                log("Kick chat sidebar still open after close click", {
                  dataChat: updatedChatSignals.dataChat,
                });
              }
              clickKickVodPlayerControls();
            }, 500);
          }, delay);
          return;
        }
      }
    }
  };

  const createWidget = () => {
    document.getElementById("video-time-url-sync")?.remove();
    document.getElementById("video-time-url-sync-style")?.remove();

    const widget = document.createElement("div");
    widget.id = "video-time-url-sync";

    const bar = document.createElement("div");
    bar.className = "vtus-bar";

    const toggleButton = document.createElement("button");
    toggleButton.type = "button";
    toggleButton.className = "vtus-button vtus-toggle";
    toggleButton.setAttribute("aria-pressed", "false");
    toggleButton.setAttribute("aria-label", "Start time tracking");
    toggleButton.title = "Tracking inactive — click to start";
    toggleButton.textContent = "⚪";

    const historyTriggerButton = document.createElement("button");
    historyTriggerButton.type = "button";
    historyTriggerButton.className = "vtus-button vtus-history-trigger";
    historyTriggerButton.setAttribute("aria-haspopup", "menu");
    historyTriggerButton.setAttribute("aria-expanded", "false");
    historyTriggerButton.setAttribute("aria-controls", "vtus-history-menu");
    historyTriggerButton.setAttribute("aria-label", "Open saved time history");
    historyTriggerButton.title = "Select a saved time";

    const timeDisplay = document.createElement("span");
    timeDisplay.className = "vtus-display";
    timeDisplay.setAttribute("aria-live", "polite");
    timeDisplay.textContent = "none";

    const historyChevron = document.createElement("span");
    historyChevron.className = "vtus-chevron";
    historyChevron.setAttribute("aria-hidden", "true");
    historyChevron.textContent = "▾";

    historyTriggerButton.append(timeDisplay, historyChevron);

    const sendUrlButton = document.createElement("button");
    sendUrlButton.type = "button";
    sendUrlButton.className = "vtus-button vtus-sync";
    sendUrlButton.setAttribute("aria-label", "Send saved time to URL");
    sendUrlButton.title = "Send saved time to URL";
    sendUrlButton.textContent = "URL";

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "vtus-button vtus-close";
    closeButton.setAttribute("aria-label", "Close sync control and remove URL time");
    closeButton.title = "Close and remove URL time";

    const closeIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    closeIcon.setAttribute("viewBox", "0 0 12 12");
    closeIcon.setAttribute("width", "12");
    closeIcon.setAttribute("height", "12");
    closeIcon.setAttribute("aria-hidden", "true");
    closeIcon.classList.add("vtus-close-icon");

    const closePath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    closePath.setAttribute("d", "M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5");
    closePath.setAttribute("fill", "none");
    closePath.setAttribute("stroke", "currentColor");
    closePath.setAttribute("stroke-width", "1.8");
    closePath.setAttribute("stroke-linecap", "round");

    closeIcon.append(closePath);
    closeButton.append(closeIcon);

    bar.append(toggleButton, historyTriggerButton, sendUrlButton, closeButton);

    const historyMenu = document.createElement("div");
    historyMenu.id = "vtus-history-menu";
    historyMenu.className = "vtus-history-menu";
    historyMenu.setAttribute("role", "menu");
    historyMenu.setAttribute("aria-label", "Saved time history");
    historyMenu.hidden = true;

    const historyHeader = document.createElement("div");
    historyHeader.className = "vtus-history-header";

    const historyTitle = document.createElement("span");
    historyTitle.className = "vtus-history-title";
    historyTitle.textContent = "Saved times";

    const clearHistoryButton = document.createElement("button");
    clearHistoryButton.type = "button";
    clearHistoryButton.className = "vtus-clear-history";
    clearHistoryButton.textContent = "Clear history";

    historyHeader.append(historyTitle, clearHistoryButton);

    const historyList = document.createElement("div");
    historyList.className = "vtus-history-list";

    historyMenu.append(historyHeader, historyList);
    widget.append(historyMenu, bar);

    const style = document.createElement("style");
    style.id = "video-time-url-sync-style";
    style.textContent = `
      #video-time-url-sync,
      #video-time-url-sync * {
        box-sizing: border-box;
      }

      #video-time-url-sync {
        position: fixed;
        left: 50%;
        bottom: 16px;
        transform: translateX(-50%);
        z-index: 2147483647;
        font: 12px/1.3 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #cbd5e1;
      }

      #video-time-url-sync.vtus-kick {
        top: 16px;
        bottom: auto;
      }

      #video-time-url-sync[hidden] {
        display: none;
      }

      #video-time-url-sync .vtus-bar {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 3px;
        color: #cbd5e1;
        background: rgba(15, 23, 42, 0.94);
        border: 1px solid rgba(148, 163, 184, 0.18);
        border-radius: 9px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.34);
        backdrop-filter: blur(10px);
      }

      #video-time-url-sync .vtus-button {
        min-width: 30px;
        min-height: 30px;
        padding: 0;
        color: #cbd5e1;
        background: transparent;
        border: 0;
        border-radius: 6px;
        font: 12px/1 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-weight: 600;
        cursor: pointer;
        transition: background-color 120ms ease, color 120ms ease;
      }

      #video-time-url-sync .vtus-toggle {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        font-size: 14px;
        line-height: 1;
      }

      #video-time-url-sync .vtus-toggle.is-active {
        background: rgba(34, 197, 94, 0.2);
      }

      #video-time-url-sync .vtus-toggle.is-active:hover {
        background: rgba(34, 197, 94, 0.3);
      }

      #video-time-url-sync .vtus-history-trigger {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 0 8px;
        background: rgba(148, 163, 184, 0.08);
      }

      #video-time-url-sync .vtus-history-trigger.is-external {
        color: #bfdbfe;
        background: rgba(59, 130, 246, 0.18);
      }

      #video-time-url-sync .vtus-history-trigger.is-open {
        background: rgba(248, 250, 252, 0.16);
      }

      #video-time-url-sync .vtus-chevron {
        font-size: 10px;
        color: #94a3b8;
        transition: transform 140ms ease;
      }

      #video-time-url-sync .vtus-history-trigger.is-open .vtus-chevron {
        transform: rotate(180deg);
      }

      #video-time-url-sync .vtus-sync {
        padding: 0 8px;
      }

      #video-time-url-sync .vtus-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
      }

      #video-time-url-sync .vtus-close-icon {
        display: block;
        width: 12px;
        height: 12px;
        flex: none;
      }

      #video-time-url-sync .vtus-button:not(:disabled):hover {
        background: rgba(248, 250, 252, 0.12);
      }

      #video-time-url-sync .vtus-history-trigger.is-external:not(:disabled):hover {
        background: rgba(59, 130, 246, 0.28);
      }

      #video-time-url-sync .vtus-button:disabled {
        cursor: not-allowed;
        opacity: 0.45;
      }

      #video-time-url-sync .vtus-display {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }

      #video-time-url-sync .vtus-history-menu {
        position: absolute;
        left: 50%;
        bottom: calc(100% + 8px);
        transform: translateX(-50%);
        width: 300px;
        max-width: calc(100vw - 24px);
        background: rgba(15, 23, 42, 0.97);
        border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 10px;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(12px);
        overflow: hidden;
      }

      #video-time-url-sync.vtus-kick .vtus-history-menu {
        top: calc(100% + 8px);
        bottom: auto;
      }

      #video-time-url-sync .vtus-history-menu[hidden] {
        display: none;
      }

      #video-time-url-sync .vtus-history-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      }

      #video-time-url-sync .vtus-history-title {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        color: #94a3b8;
      }

      #video-time-url-sync .vtus-clear-history {
        padding: 4px 8px;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: #fca5a5;
        font: 11px/1.1 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-weight: 600;
        cursor: pointer;
        transition: background-color 120ms ease, color 120ms ease;
      }

      #video-time-url-sync .vtus-clear-history:not(:disabled):hover {
        background: rgba(239, 68, 68, 0.18);
        color: #fecaca;
      }

      #video-time-url-sync .vtus-clear-history:disabled {
        cursor: not-allowed;
        opacity: 0.4;
      }

      #video-time-url-sync .vtus-history-list {
        max-height: 240px;
        overflow-y: auto;
        padding: 4px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      #video-time-url-sync .vtus-history-item {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: 8px 10px;
        border: 1px solid transparent;
        border-radius: 7px;
        background: transparent;
        color: #e2e8f0;
        text-align: left;
        cursor: pointer;
        font: 12px/1.3 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        transition: background-color 120ms ease, border-color 120ms ease;
      }

      #video-time-url-sync .vtus-history-item:hover {
        background: rgba(248, 250, 252, 0.08);
      }

      #video-time-url-sync .vtus-history-item.is-selected {
        background: rgba(59, 130, 246, 0.18);
        border-color: rgba(96, 165, 250, 0.36);
      }

      #video-time-url-sync .vtus-history-item-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      #video-time-url-sync .vtus-history-item-left {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }

      #video-time-url-sync .vtus-history-time {
        font-size: 13px;
        font-weight: 700;
        color: #f8fafc;
        font-variant-numeric: tabular-nums;
      }

      #video-time-url-sync .vtus-badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 5px;
        border-radius: 4px;
        font-size: 10px;
        font-weight: 600;
        line-height: 1;
        background: rgba(34, 197, 94, 0.18);
        color: #86efac;
      }

      #video-time-url-sync .vtus-badge-selected {
        background: rgba(59, 130, 246, 0.25);
        color: #bfdbfe;
      }

      #video-time-url-sync .vtus-history-updated {
        font-size: 11px;
        color: #94a3b8;
        white-space: nowrap;
        flex: none;
      }

      #video-time-url-sync .vtus-history-item-title {
        font-size: 11px;
        color: #94a3b8;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      #video-time-url-sync .vtus-history-empty {
        padding: 18px 12px;
        text-align: center;
        font-size: 12px;
        color: #94a3b8;
      }
    `;

    const container = document.body || document.documentElement;
    container.append(style, widget);
    log("created widget", {
      hostname: window.location.hostname,
      pathname: window.location.pathname,
      parent: container.tagName,
    });
    return widget;
  };

  let widget;
  let toggleButton;
  let historyTriggerButton;
  let historyMenu;
  let historyList;
  let clearHistoryButton;
  let sendUrlButton;
  let display;
  let closeButton;
  let widgetDismissed = false;
  let trackingActive = false;
  let trackingIntervalId = null;
  let historyMenuOpen = false;
  let currentVideoKey = getVideoKey();
  let selectedVideoKey = currentVideoKey;

  const stopTrackingTimer = () => {
    if (trackingIntervalId !== null) {
      window.clearInterval(trackingIntervalId);
      trackingIntervalId = null;
    }
  };

  const startTrackingTimer = () => {
    stopTrackingTimer();
    trackingIntervalId = window.setInterval(() => {
      if (!trackingActive) {
        stopTrackingTimer();
        return;
      }

      if (saveCurrentPlaybackTime()) {
        updateWidget();
      }
    }, TRACKING_INTERVAL_MS);
  };

  const setTrackingActive = (nextActive) => {
    trackingActive = Boolean(nextActive) && isSyncablePage();

    if (trackingActive) {
      saveCurrentPlaybackTime();
      startTrackingTimer();
    } else {
      stopTrackingTimer();
    }

    log("time tracking state changed", {
      trackingActive,
      videoKey: getVideoKey(),
    });
    updateWidget();
  };

  const renderHistoryMenu = (historyEntries, activeEntry) => {
    if (!historyMenu || !historyList || !clearHistoryButton) return;

    const previousScrollTop = historyList.scrollTop;
    const videoKey = getVideoKey();
    const now = Date.now();

    historyMenu.hidden = !historyMenuOpen;
    clearHistoryButton.disabled = historyEntries.length === 0;

    if (!historyMenuOpen) return;

    historyList.textContent = "";

    if (historyEntries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "vtus-history-empty";
      empty.textContent = "No saved times yet";
      historyList.append(empty);
      return;
    }

    for (const entry of historyEntries) {
      const isSelected = activeEntry?.videoKey === entry.videoKey;
      const isCurrentVideo = videoKey !== null && entry.videoKey === videoKey;

      const item = document.createElement("button");
      item.type = "button";
      item.className = "vtus-history-item";
      item.classList.toggle("is-selected", isSelected);
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(isSelected));
      item.title = formatExactTimestamp(entry.updatedAt);

      const topRow = document.createElement("div");
      topRow.className = "vtus-history-item-top";

      const leftGroup = document.createElement("span");
      leftGroup.className = "vtus-history-item-left";

      const timeEl = document.createElement("span");
      timeEl.className = "vtus-history-time";
      timeEl.textContent = formatSeconds(entry.seconds);
      leftGroup.append(timeEl);

      if (isCurrentVideo) {
        const currentBadge = document.createElement("span");
        currentBadge.className = "vtus-badge";
        currentBadge.textContent = "Current";
        leftGroup.append(currentBadge);
      }

      if (isSelected) {
        const selectedBadge = document.createElement("span");
        selectedBadge.className = "vtus-badge vtus-badge-selected";
        selectedBadge.textContent = "Selected";
        leftGroup.append(selectedBadge);
      }

      const updatedEl = document.createElement("span");
      updatedEl.className = "vtus-history-updated";
      updatedEl.textContent = formatLastUpdated(entry.updatedAt, now);

      topRow.append(leftGroup, updatedEl);

      const titleEl = document.createElement("div");
      titleEl.className = "vtus-history-item-title";
      titleEl.textContent = entry.title || getFallbackVideoLabel(entry.videoKey);

      item.append(topRow, titleEl);

      item.addEventListener("click", () => {
        selectedVideoKey = entry.videoKey;
        historyMenuOpen = false;
        log("selected saved time from history", {
          videoKey: entry.videoKey,
          seconds: entry.seconds,
        });
        updateWidget();
      });

      historyList.append(item);
    }

    historyList.scrollTop = previousScrollTop;
  };

  const ensureWidget = () => {
    if (
      widget?.isConnected &&
      toggleButton?.isConnected &&
      historyTriggerButton?.isConnected &&
      historyMenu?.isConnected &&
      historyList?.isConnected &&
      clearHistoryButton?.isConnected &&
      sendUrlButton?.isConnected &&
      display?.isConnected &&
      closeButton?.isConnected
    ) {
      return true;
    }

    widget = createWidget();
    toggleButton = widget.querySelector(".vtus-toggle");
    historyTriggerButton = widget.querySelector(".vtus-history-trigger");
    historyMenu = widget.querySelector(".vtus-history-menu");
    historyList = widget.querySelector(".vtus-history-list");
    clearHistoryButton = widget.querySelector(".vtus-clear-history");
    sendUrlButton = widget.querySelector(".vtus-sync");
    display = widget.querySelector(".vtus-display");
    closeButton = widget.querySelector(".vtus-close");

    if (
      !(toggleButton instanceof HTMLButtonElement) ||
      !(historyTriggerButton instanceof HTMLButtonElement) ||
      !(historyMenu instanceof HTMLElement) ||
      !(historyList instanceof HTMLElement) ||
      !(clearHistoryButton instanceof HTMLButtonElement) ||
      !(sendUrlButton instanceof HTMLButtonElement) ||
      !(display instanceof HTMLElement) ||
      !(closeButton instanceof HTMLButtonElement)
    ) {
      return false;
    }

    toggleButton.addEventListener("click", () => {
      setTrackingActive(!trackingActive);
    });

    historyTriggerButton.addEventListener("click", () => {
      historyMenuOpen = !historyMenuOpen;
      updateWidget();
    });

    clearHistoryButton.addEventListener("click", () => {
      clearSavedHistory();
      selectedVideoKey = getVideoKey();
      log("cleared saved time history");
      updateWidget();
    });

    sendUrlButton.addEventListener("click", () => {
      historyMenuOpen = false;
      sendSavedTimeToUrl();
      updateWidget();
    });

    closeButton.addEventListener("click", () => {
      widgetDismissed = true;
      historyMenuOpen = false;
      setTrackingActive(false);
      clearUrlTimeParam();
      updateWidget();
    });

    return true;
  };

  const updateWidget = () => {
    if (!ensureWidget()) {
      log("widget controls missing", {
        hostname: window.location.hostname,
        pathname: window.location.pathname,
      });
      return;
    }

    const syncable = isSyncablePage();
    const videoKey = getVideoKey();
    const historyEntries = getSavedHistoryEntries();
    const activeEntry = getActiveSavedEntry(historyEntries);
    const savedSeconds = activeEntry ? activeEntry.seconds : null;
    const isExternalSelection = Boolean(activeEntry && videoKey && activeEntry.videoKey !== videoKey);
    const isKickPage = isKickHost(window.location.hostname);

    if (!syncable || widgetDismissed) {
      historyMenuOpen = false;
    }

    widget.classList.toggle("vtus-kick", isKickPage);
    widget.hidden = widgetDismissed || !syncable;

    toggleButton.disabled = !syncable;
    toggleButton.classList.toggle("is-active", trackingActive);
    toggleButton.setAttribute("aria-pressed", String(trackingActive));
    toggleButton.textContent = trackingActive ? "🟢" : "⚪";
    toggleButton.setAttribute("aria-label", trackingActive ? "Stop time tracking" : "Start time tracking");
    toggleButton.title = trackingActive
      ? "Tracking active — click to stop"
      : "Tracking inactive — click to start";

    historyTriggerButton.disabled = !syncable;
    historyTriggerButton.classList.toggle("is-open", historyMenuOpen);
    historyTriggerButton.classList.toggle("is-external", isExternalSelection);
    historyTriggerButton.setAttribute("aria-expanded", String(historyMenuOpen));
    historyTriggerButton.title = activeEntry
      ? `${activeEntry.title || getFallbackVideoLabel(activeEntry.videoKey)} — ${formatExactTimestamp(activeEntry.updatedAt)}`
      : "Open saved time history";

    display.textContent = savedSeconds === null ? "none" : formatSeconds(savedSeconds);

    sendUrlButton.disabled = !syncable || savedSeconds === null;

    renderHistoryMenu(historyEntries, activeEntry);

    log("updated widget", {
      hidden: widget.hidden,
      historyCount: historyEntries.length,
      historyMenuOpen,
      hostname: window.location.hostname,
      isKickPage,
      pathname: window.location.pathname,
      savedSeconds,
      selectedVideoKey: activeEntry?.videoKey ?? null,
      syncable,
      trackingActive,
    });
  };

  const handleUrlChange = () => {
    const nextVideoKey = getVideoKey();
    if (nextVideoKey !== currentVideoKey) {
      currentVideoKey = nextVideoKey;
      selectedVideoKey = nextVideoKey;
      historyMenuOpen = false;
      if (trackingActive) {
        setTrackingActive(false);
      }
    }

    updateWidget();
    closeYouTubeLiveChat();
    clickKickVodPlayerControls();
  };

  History.prototype.pushState = function pushState(...args) {
    const result = nativePushState.apply(this, args);
    window.dispatchEvent(new Event("video-time-url-sync:urlchange"));
    return result;
  };

  History.prototype.replaceState = function replaceState(...args) {
    const result = nativeReplaceState.apply(this, args);
    window.dispatchEvent(new Event("video-time-url-sync:urlchange"));
    return result;
  };

  const handlePageMutation = () => {
    closeYouTubeLiveChat();
    clickKickVodPlayerControls();
  };

  const observer = new MutationObserver(handlePageMutation);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  document.addEventListener("click", (event) => {
    if (!historyMenuOpen || !widget) return;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (path.includes(widget) || (event.target instanceof Node && widget.contains(event.target))) {
      return;
    }
    historyMenuOpen = false;
    updateWidget();
  });

  document.addEventListener("keydown", (event) => {
    if (!historyMenuOpen || event.key !== "Escape") return;
    historyMenuOpen = false;
    updateWidget();
    historyTriggerButton?.focus();
  });

  window.addEventListener("popstate", handleUrlChange);
  window.addEventListener("load", updateWidget);
  window.addEventListener("storage", (event) => {
    if (
      event.key === null ||
      event.key.startsWith(STORAGE_KEY_PREFIX) ||
      event.key === LEGACY_SAVED_TIME_STORAGE_KEY
    ) {
      updateWidget();
    }
  });
  window.addEventListener("video-time-url-sync:urlchange", handleUrlChange);
  window.addEventListener("yt-navigate-finish", handleUrlChange);

  try {
    updateWidget();
    closeYouTubeLiveChat();
    clickKickVodPlayerControls();
  } catch (error) {
    console.error("[Video Time URL Sync]", "startup failed", error);
  }
})();
