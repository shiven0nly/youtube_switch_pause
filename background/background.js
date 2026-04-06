/**
 * YT FocusPause - Background Service Worker (Manifest V3)
 *
 * Responsibilities:
 * - Listen for tab activation/deactivation events
 * - Listen for tab updates (navigation, URL changes)
 * - Relay pause/resume commands to content scripts
 * - Manage enabled/disabled state via chrome.storage
 * - Track which YouTube tabs have active video sessions
 */

// ─── Constants ───────────────────────────────────────────────────────────────

const YOUTUBE_ORIGIN = 'youtube.com';
const MESSAGES = {
  PAUSE:          'YFP_PAUSE',
  RESUME:         'YFP_RESUME',
  GET_STATUS:     'YFP_GET_STATUS',
  TOGGLE_ENABLED: 'YFP_TOGGLE_ENABLED',
  STATE_CHANGED:  'YFP_STATE_CHANGED',
};

// ─── State ────────────────────────────────────────────────────────────────────

/**
 * In-memory set of YouTube tab IDs that have been initialized.
 * This is rebuilt on service worker restart via tab querying.
 * @type {Set<number>}
 */
const youtubeTabs = new Set();

// ─── Utilities ────────────────────────────────────────────────────────────────

/**
 * Returns true if the given URL belongs to YouTube.
 * @param {string|undefined} url
 * @returns {boolean}
 */
function isYouTubeUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.hostname.endsWith(YOUTUBE_ORIGIN);
  } catch {
    return false;
  }
}

/**
 * Safely sends a message to a content script in the given tab.
 * Fails silently if the tab has no active content script (e.g., page is loading).
 * @param {number} tabId
 * @param {object} message
 */
async function sendToTab(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // Content script not ready or tab was closed — expected, not an error
  }
}

/**
 * Reads the global enabled state from storage.
 * Defaults to true (enabled) if not set.
 * @returns {Promise<boolean>}
 */
async function isEnabled() {
  const { enabled = true } = await chrome.storage.local.get('enabled');
  return enabled;
}

/**
 * Broadcast a state change to all connected popup ports (if any).
 * Uses chrome.runtime messaging for simplicity.
 */
async function broadcastState() {
  const { enabled = true } = await chrome.storage.local.get('enabled');
  chrome.runtime.sendMessage({ type: MESSAGES.STATE_CHANGED, enabled }).catch(() => {});
}

// ─── Core Logic ───────────────────────────────────────────────────────────────

/**
 * Sends a PAUSE command to a specific YouTube tab.
 * @param {number} tabId
 */
async function pauseTab(tabId) {
  if (!youtubeTabs.has(tabId)) return;
  await sendToTab(tabId, { type: MESSAGES.PAUSE });
}

/**
 * Sends a RESUME command to a specific YouTube tab.
 * @param {number} tabId
 */
async function resumeTab(tabId) {
  if (!youtubeTabs.has(tabId)) return;
  await sendToTab(tabId, { type: MESSAGES.RESUME });
}

/**
 * Handles a tab becoming active (focused by the user).
 * - Resumes the newly activated YouTube tab (if enabled)
 * - Pauses all other YouTube tabs in the same window
 * @param {number} activeTabId
 * @param {number} windowId
 */
async function handleTabActivated(activeTabId, windowId) {
  if (!(await isEnabled())) return;

  // Get all tabs in the same window
  const allWindowTabs = await chrome.tabs.query({ windowId });

  for (const tab of allWindowTabs) {
    if (!isYouTubeUrl(tab.url) || !tab.id) continue;

    if (tab.id === activeTabId) {
      await resumeTab(tab.id);
    } else {
      await pauseTab(tab.id);
    }
  }
}

/**
 * Handles a window gaining or losing focus.
 * - If focus is lost (windowId === WINDOW_ID_NONE), pause all YouTube tabs
 * - If focus is gained, resume the active YouTube tab in that window
 * @param {number} windowId
 */
async function handleWindowFocusChanged(windowId) {
  if (!(await isEnabled())) return;

  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    // Browser lost focus — pause all YouTube tabs across all windows
    for (const tabId of youtubeTabs) {
      await pauseTab(tabId);
    }
    return;
  }

  // A window became active — resume only the currently active tab in that window
  const [activeTab] = await chrome.tabs.query({ active: true, windowId });
  if (activeTab?.id && isYouTubeUrl(activeTab.url)) {
    await resumeTab(activeTab.id);
  }
}

// ─── Tab Lifecycle Management ─────────────────────────────────────────────────

/**
 * Scans existing tabs on startup to rebuild in-memory YouTube tab set.
 * Required because the service worker can be killed and restarted.
 */
async function syncExistingYouTubeTabs() {
  youtubeTabs.clear();
  const tabs = await chrome.tabs.query({ url: '*://*.youtube.com/*' });
  for (const tab of tabs) {
    if (tab.id != null) youtubeTabs.add(tab.id);
  }
}

// ─── Event Listeners ──────────────────────────────────────────────────────────

// Fired when the user switches to a different tab
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  handleTabActivated(tabId, windowId);
});

// Fired when a window gains or loses OS focus
chrome.windows.onFocusChanged.addListener((windowId) => {
  handleWindowFocusChanged(windowId);
});

// Fired when a tab navigates or its URL changes
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    // Tab is navigating — remove from our set until content script re-registers
    youtubeTabs.delete(tabId);
  }

  if (changeInfo.status === 'complete' && isYouTubeUrl(tab.url)) {
    youtubeTabs.add(tabId);
  }
});

// Fired when a tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  youtubeTabs.delete(tabId);
});

// Handle messages from content scripts and popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {

    // Content script announces its presence
    case 'YFP_CONTENT_READY': {
      if (sender.tab?.id != null && isYouTubeUrl(sender.tab.url)) {
        youtubeTabs.add(sender.tab.id);
        // Immediately pause if this tab is not currently active
        chrome.tabs.query({ active: true, currentWindow: true }).then(([activeTab]) => {
          if (activeTab?.id !== sender.tab.id) {
            pauseTab(sender.tab.id);
          }
        });
      }
      sendResponse({ ok: true });
      break;
    }

    // Popup requesting current state
    case MESSAGES.GET_STATUS: {
      chrome.storage.local.get(['enabled']).then(({ enabled = true }) => {
        sendResponse({ enabled, youtubeTabs: [...youtubeTabs] });
      });
      return true; // async sendResponse
    }

    // Popup toggling enabled state
    case MESSAGES.TOGGLE_ENABLED: {
      const newState = message.enabled;
      chrome.storage.local.set({ enabled: newState }).then(async () => {
        if (!newState) {
          // Extension disabled — resume all YouTube tabs
          for (const tabId of youtubeTabs) {
            await resumeTab(tabId);
          }
        } else {
          // Extension enabled — pause non-active YouTube tabs immediately
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          for (const tabId of youtubeTabs) {
            if (tabId !== activeTab?.id) {
              await pauseTab(tabId);
            }
          }
        }
        sendResponse({ ok: true, enabled: newState });
      });
      return true; // async sendResponse
    }

    default:
      break;
  }
});

// Initialize on service worker startup
chrome.runtime.onStartup.addListener(syncExistingYouTubeTabs);
chrome.runtime.onInstalled.addListener(() => {
  syncExistingYouTubeTabs();
  // Set default state
  chrome.storage.local.get('enabled', ({ enabled }) => {
    if (enabled === undefined) {
      chrome.storage.local.set({ enabled: true });
    }
  });
});

// Also sync immediately when the service worker first runs (not just onStartup)
syncExistingYouTubeTabs();
