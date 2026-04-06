
(function YTFocusPause() {
  'use strict';

  // ─── Guard: don't inject twice on same page ──────────────────────────────
  if (window.__ytfp_initialized__) return;
  window.__ytfp_initialized__ = true;

  // ─── Constants ────────────────────────────────────────────────────────────

  const MESSAGES = {
    PAUSE:  'YFP_PAUSE',
    RESUME: 'YFP_RESUME',
  };

  // YouTube SPA navigation events
  const YT_NAVIGATE_EVENTS = [
    'yt-navigate-finish',
    'yt-page-data-updated',
    'yt-navigate-start',
  ];

  // Selector for the primary player container
  const PLAYER_SELECTOR = '#movie_player video, ytd-player video, #player video';

  // How long to wait for the player to appear after navigation (ms)
  const PLAYER_SCAN_TIMEOUT  = 8000;
  const PLAYER_SCAN_INTERVAL = 300;

  // ─── State ────────────────────────────────────────────────────────────────

  let videoEl       = null;  // The active <video> element
  let wasPaused     = false; // Was the video already paused before we did it?
  let extensionEnabled = true; // Mirrored from storage
  let playerScanTimer  = null; // Interval for scanning the DOM for a video

  // ─── Utilities ────────────────────────────────────────────────────────────

  /**
   * Checks whether an ad is currently playing.
   * YouTube ads include the `.ad-showing` class on the player container.
   * @returns {boolean}
   */
  function isAdPlaying() {
    return !!document.querySelector('.ad-showing');
  }

  /**
   * Returns true if Picture-in-Picture is active for our video element.
   * When in PiP, the video is detached from the tab's visibility — we
   * should not auto-pause it (user intentionally moved it to PiP).
   * @returns {boolean}
   */
  function isPiPActive() {
    return document.pictureInPictureElement != null;
  }

  /**
   * Checks whether the video is currently "live" (a livestream).
   * We still pause live streams — this is informational only.
   * @returns {boolean}
   */
  function isLiveStream() {
    return !!document.querySelector('.ytp-live-badge');
  }

  /**
   * Find the primary YouTube video element.
   * Prefers the fullscreen player, then falls back to the main player.
   * Filters out backdrop/preview videos that YouTube sometimes renders.
   * @returns {HTMLVideoElement|null}
   */
  function findPrimaryVideoElement() {
    const candidates = Array.from(document.querySelectorAll(PLAYER_SELECTOR));

    // Filter out backdrop / preview / thumbnail videos — they have no src
    // and are typically very small or have data-preview attributes
    const valid = candidates.filter(v =>
      v.readyState > 0 ||        // has loaded some data
      v.src ||                    // has a src
      v.currentSrc               // or a resolved src
    );

    // Prefer the one that's currently playing or paused (not ended)
    const playing = valid.find(v => !v.paused && !v.ended);
    if (playing) return playing;

    const nonEnded = valid.find(v => !v.ended && v.readyState > 0);
    if (nonEnded) return nonEnded;

    return valid[0] ?? null;
  }

  // ─── Pause / Resume Logic ─────────────────────────────────────────────────

  /**
   * Pauses the YouTube video.
   * Guards against: ads, PiP mode, already-paused video, disabled extension.
   */
  function pauseVideo() {
    if (!extensionEnabled) return;
    if (!videoEl || videoEl.paused || videoEl.ended) return;
    if (isAdPlaying()) return;  // Never interrupt ad playback
    if (isPiPActive()) return;  // Video is detached in PiP — don't pause

    wasPaused = false; // WE are the ones pausing it
    videoEl.pause();
  }

  /**
   * Resumes the YouTube video.
   * Guards against: already-playing video, disabled extension.
   * Only resumes if WE paused it (not if the user manually paused).
   */
  function resumeVideo() {
    if (!extensionEnabled) return;
    if (!videoEl || !videoEl.paused) return;
    if (wasPaused) return; // We didn't pause it — don't resume automatically

    videoEl.play().catch(() => {
      // Autoplay policy may block resume in some edge cases
      // This is expected and safe to ignore
    });
  }

  // ─── Player Attachment ────────────────────────────────────────────────────

  /**
   * Track whether the user manually paused/unpaused so we don't override intent.
   */
  function onUserPause() {
    wasPaused = true;  // User initiated pause — don't auto-resume
  }

  function onUserPlay() {
    wasPaused = false; // User resumed — allow auto-pause again
  }

  let boundPause = null;
  let boundPlay  = null;

  /**
   * Attaches pause/play event listeners to the video element.
   * Call this after finding a new video element.
   * Cleans up previous listeners first.
   */
  function attachVideoListeners(el) {
    if (boundPause && videoEl) {
      videoEl.removeEventListener('pause', boundPause);
      videoEl.removeEventListener('play',  boundPlay);
    }

    videoEl    = el;
    boundPause = onUserPause;
    boundPlay  = onUserPlay;

    // Reset state when a new video is attached
    wasPaused = el.paused;

    el.addEventListener('pause', boundPause, { passive: true });
    el.addEventListener('play',  boundPlay,  { passive: true });
  }

  /**
   * Starts scanning the DOM for a video element.
   * Stops once found or after PLAYER_SCAN_TIMEOUT ms.
   */
  function startPlayerScan() {
    stopPlayerScan();

    const deadline = Date.now() + PLAYER_SCAN_TIMEOUT;
    playerScanTimer = setInterval(() => {
      const el = findPrimaryVideoElement();
      if (el) {
        stopPlayerScan();
        attachVideoListeners(el);
      } else if (Date.now() > deadline) {
        stopPlayerScan(); // Give up
      }
    }, PLAYER_SCAN_INTERVAL);
  }

  function stopPlayerScan() {
    if (playerScanTimer != null) {
      clearInterval(playerScanTimer);
      playerScanTimer = null;
    }
  }

  // ─── SPA Navigation Handling ──────────────────────────────────────────────

  /**
   * YouTube is an SPA (Single Page Application). When the user clicks a video
   * link, the URL updates but the page does NOT reload. We must re-detect the
   * player on every navigation using YouTube's custom events.
   */
  function onYTNavigate() {
    videoEl    = null;
    wasPaused  = false;
    startPlayerScan();
  }

  for (const evt of YT_NAVIGATE_EVENTS) {
    document.addEventListener(evt, onYTNavigate, { passive: true });
  }

  // ─── Visibility Change (local fallback) ───────────────────────────────────

  /**
   * visibilitychange fires when:
   * - The user switches tabs within the same window
   * - The user minimizes the window
   * - The user opens DevTools (partial visibility change)
   *
   * The background script handles cross-window logic.
   * This is a faster local handler that works even if the background
   * script's message hasn't arrived yet.
   */
  function onVisibilityChange() {
    if (!extensionEnabled) return;

    if (document.visibilityState === 'hidden') {
      pauseVideo();
    } else if (document.visibilityState === 'visible') {
      resumeVideo();
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange, { passive: true });

  // ─── Message Handler ──────────────────────────────────────────────────────

  /**
   * Listens for commands from the background service worker.
   * Background script provides cross-window coordination that
   * visibilitychange alone cannot handle.
   */
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    switch (message.type) {
      case MESSAGES.PAUSE:
        pauseVideo();
        sendResponse({ ok: true });
        break;

      case MESSAGES.RESUME:
        resumeVideo();
        sendResponse({ ok: true });
        break;

      default:
        break;
    }
    // Return false — synchronous response is fine here
    return false;
  });

  // ─── Storage Sync ─────────────────────────────────────────────────────────

  /**
   * Keep extensionEnabled in sync with chrome.storage.local.
   * This ensures the content script respects the popup toggle immediately.
   */
  chrome.storage.local.get('enabled', ({ enabled = true }) => {
    extensionEnabled = enabled;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'enabled' in changes) {
      extensionEnabled = changes.enabled.newValue;
      // If disabled, resume video if we had paused it
      if (!extensionEnabled && videoEl && videoEl.paused && !wasPaused) {
        videoEl.play().catch(() => {});
      }
    }
  });

  // ─── Initialization ───────────────────────────────────────────────────────

  /**
   * Signal readiness to the background script.
   * Background script will track this tab and immediately pause if needed.
   */
  chrome.runtime.sendMessage({ type: 'YFP_CONTENT_READY' }).catch(() => {});

  /**
   * Try to find a video immediately (handles page-load case).
   * Also start scanning for late-rendering players (ads, lazy hydration).
   */
  const immediateVideo = findPrimaryVideoElement();
  if (immediateVideo) {
    attachVideoListeners(immediateVideo);
  } else {
    startPlayerScan();
  }

  // ─── Cleanup on Unload ────────────────────────────────────────────────────

  /**
   * Clean up all listeners when the page is about to be unloaded.
   * Prevents memory leaks between SPA navigations.
   */
  window.addEventListener('pagehide', () => {
    stopPlayerScan();
    document.removeEventListener('visibilitychange', onVisibilityChange);

    for (const evt of YT_NAVIGATE_EVENTS) {
      document.removeEventListener(evt, onYTNavigate);
    }

    if (videoEl && boundPause) {
      videoEl.removeEventListener('pause', boundPause);
      videoEl.removeEventListener('play',  boundPlay);
    }

    // Reset init guard for bfcache restoration
    delete window.__ytfp_initialized__;
  }, { once: true });

})();
