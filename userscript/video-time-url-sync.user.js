// ==UserScript==
// @name         Video Time URL Sync
// @namespace    https://github.com/evan6seven/youtube-time-url-sync
// @version      1.3.0
// @description  Tracks playback time in localStorage on demand and lets you send the saved time to the URL's t= parameter.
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
  const TRACKING_INTERVAL_MS = 3000;

  const getStorageKey = () => {
    const { hostname, pathname, search } = window.location;

    if (isYouTubeHost(hostname)) {
      if (pathname !== "/watch") return null;
      const videoId = new URLSearchParams(search).get("v");
      return videoId ? `${STORAGE_KEY_PREFIX}youtube:${videoId}` : null;
    }

    if (isKickHost(hostname)) {
      if (!isKickSyncablePath(pathname)) return null;
      const normalizedPath = pathname.replace(/\/+$/, "") || "/";
      return `${STORAGE_KEY_PREFIX}kick:${normalizedPath}`;
    }

    return null;
  };

  const getSavedTime = () => {
    const storageKey = getStorageKey();
    if (!storageKey) return null;

    try {
      const rawValue = window.localStorage.getItem(storageKey);
      if (rawValue === null || !/^\d+$/.test(rawValue.trim())) return null;
      const seconds = Number.parseInt(rawValue, 10);
      return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
    } catch (error) {
      log("failed to read saved time from localStorage", error);
      return null;
    }
  };

  const saveCurrentPlaybackTime = () => {
    if (!isSyncablePage()) return false;
    const storageKey = getStorageKey();
    if (!storageKey) return false;
    const video = getVideoElement();
    if (!video) return false;
    if (!Number.isFinite(video.currentTime) || video.currentTime < 0) return false;

    const seconds = Math.max(0, Math.floor(video.currentTime));

    try {
      const existing = getSavedTime();
      if (existing === seconds) return false;
      window.localStorage.setItem(storageKey, String(seconds));
      return true;
    } catch (error) {
      log("failed to save time to localStorage", error);
      return false;
    }
  };

  const sendSavedTimeToUrl = () => {
    if (!isSyncablePage()) return false;
    const seconds = getSavedTime();
    if (seconds === null) return false;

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

    const toggleButton = document.createElement("button");
    toggleButton.type = "button";
    toggleButton.className = "vtus-button vtus-toggle";
    toggleButton.setAttribute("aria-pressed", "false");
    toggleButton.setAttribute("aria-label", "Start time tracking");
    toggleButton.title = "Start time tracking";
    toggleButton.textContent = "Inactive";

    const timeDisplay = document.createElement("span");
    timeDisplay.className = "vtus-display";
    timeDisplay.setAttribute("aria-live", "polite");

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
    closeButton.textContent = "×";

    widget.append(toggleButton, timeDisplay, sendUrlButton, closeButton);

    const style = document.createElement("style");
    style.id = "video-time-url-sync-style";
    style.textContent = `
      #video-time-url-sync {
        position: fixed;
        left: 50%;
        bottom: 16px;
        transform: translateX(-50%);
        z-index: 2147483647;
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 2px;
        color: #cbd5e1;
        background: rgba(15, 23, 42, 0.92);
        border: 0;
        border-radius: 8px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
        font: 12px/1.3 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      #video-time-url-sync.vtus-kick {
        top: 16px;
        bottom: auto;
      }

      #video-time-url-sync[hidden] {
        display: none;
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
      }

      #video-time-url-sync .vtus-toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 0 8px;
      }

      #video-time-url-sync .vtus-toggle::before {
        content: "";
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #64748b;
        flex: none;
      }

      #video-time-url-sync .vtus-toggle.is-active {
        color: #dcfce7;
        background: rgba(34, 197, 94, 0.2);
      }

      #video-time-url-sync .vtus-toggle.is-active::before {
        background: #22c55e;
      }

      #video-time-url-sync .vtus-toggle.is-active:hover {
        background: rgba(34, 197, 94, 0.3);
      }

      #video-time-url-sync .vtus-sync {
        padding: 0 8px;
      }

      #video-time-url-sync .vtus-close {
        width: 30px;
        font-size: 20px;
        font-weight: 700;
      }

      #video-time-url-sync .vtus-button:not(:disabled):hover {
        background: rgba(248, 250, 252, 0.12);
      }

      #video-time-url-sync .vtus-button:disabled {
        cursor: not-allowed;
        opacity: 0.5;
      }

      #video-time-url-sync .vtus-display {
        padding: 0 4px;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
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
  let sendUrlButton;
  let display;
  let closeButton;
  let widgetDismissed = false;
  let trackingActive = false;
  let trackingIntervalId = null;
  let currentStorageKey = getStorageKey();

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
      storageKey: getStorageKey(),
      trackingActive,
    });
    updateWidget();
  };

  const ensureWidget = () => {
    if (
      widget?.isConnected &&
      toggleButton?.isConnected &&
      sendUrlButton?.isConnected &&
      display?.isConnected &&
      closeButton?.isConnected
    ) {
      return true;
    }

    widget = createWidget();
    toggleButton = widget.querySelector(".vtus-toggle");
    sendUrlButton = widget.querySelector(".vtus-sync");
    display = widget.querySelector(".vtus-display");
    closeButton = widget.querySelector(".vtus-close");

    if (
      !(toggleButton instanceof HTMLButtonElement) ||
      !(sendUrlButton instanceof HTMLButtonElement) ||
      !(display instanceof HTMLElement) ||
      !(closeButton instanceof HTMLButtonElement)
    ) {
      return false;
    }

    toggleButton.addEventListener("click", () => {
      setTrackingActive(!trackingActive);
    });

    sendUrlButton.addEventListener("click", () => {
      sendSavedTimeToUrl();
      updateWidget();
    });

    closeButton.addEventListener("click", () => {
      widgetDismissed = true;
      setTrackingActive(false);
      const url = new URL(window.location.href);
      url.searchParams.delete("t");
      nativeReplaceState.call(history, history.state, "", `${url.pathname}${url.search}${url.hash}`);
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
    const savedSeconds = getSavedTime();
    const isKickPage = isKickHost(window.location.hostname);

    widget.classList.toggle("vtus-kick", isKickPage);
    widget.hidden = widgetDismissed || !syncable;

    toggleButton.disabled = !syncable;
    toggleButton.classList.toggle("is-active", trackingActive);
    toggleButton.setAttribute("aria-pressed", String(trackingActive));
    toggleButton.textContent = trackingActive ? "Active" : "Inactive";
    toggleButton.setAttribute("aria-label", trackingActive ? "Stop time tracking" : "Start time tracking");
    toggleButton.title = trackingActive ? "Stop time tracking" : "Start time tracking";

    sendUrlButton.disabled = !syncable || savedSeconds === null;
    display.textContent = savedSeconds === null ? "none" : formatSeconds(savedSeconds);
    log("updated widget", {
      hidden: widget.hidden,
      hostname: window.location.hostname,
      isKickPage,
      pathname: window.location.pathname,
      savedSeconds,
      syncable,
      trackingActive,
    });
  };

  const handleUrlChange = () => {
    const nextStorageKey = getStorageKey();
    if (nextStorageKey !== currentStorageKey) {
      currentStorageKey = nextStorageKey;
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

  window.addEventListener("popstate", handleUrlChange);
  window.addEventListener("load", updateWidget);
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === getStorageKey()) {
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
