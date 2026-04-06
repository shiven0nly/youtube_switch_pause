/**
 * YT FocusPause — Popup Script
 *
 * Responsibilities:
 * - Render current enabled state from chrome.storage
 * - Handle toggle interaction and relay to background script
 * - Display count of tracked YouTube tabs
 * - Listen for state change broadcasts from background
 * - Animate state transitions
 */

(function () {
  'use strict';

  // ─── DOM References ────────────────────────────────────────────────────────

  const wrapper       = document.getElementById('popup-wrapper');
  const toggle        = document.getElementById('master-toggle');
  const statusCard    = document.getElementById('status-card');
  const statusLabel   = document.getElementById('status-label');
  const statusSub     = document.getElementById('status-sub');
  const tabCountLabel = document.getElementById('tab-count-label');

  // ─── State ────────────────────────────────────────────────────────────────

  let currentEnabled = true;

  // ─── UI Update ────────────────────────────────────────────────────────────

  /**
   * Applies visual state to all relevant elements based on enabled flag.
   * @param {boolean} enabled
   * @param {number} tabCount
   */
  function applyState(enabled, tabCount) {
    currentEnabled = enabled;

    // Toggle
    toggle.checked = enabled;
    toggle.setAttribute('aria-checked', String(enabled));

    // Status card class
    statusCard.classList.toggle('is-active',   enabled);
    statusCard.classList.toggle('is-disabled', !enabled);

    // Wrapper class
    wrapper.classList.toggle('is-disabled', !enabled);

    // Status text
    if (enabled) {
      statusLabel.textContent = 'Active';
      statusSub.textContent   = 'Pausing on tab switch';
    } else {
      statusLabel.textContent = 'Disabled';
      statusSub.textContent   = 'Videos will play normally';
    }

    // Tab count chip
    updateTabCount(tabCount);
  }

  /**
   * Updates the YouTube tab counter chip.
   * @param {number} count
   */
  function updateTabCount(count) {
    if (count === 0) {
      tabCountLabel.textContent = 'No YouTube tabs open';
    } else if (count === 1) {
      tabCountLabel.textContent = '1 YouTube tab detected';
    } else {
      tabCountLabel.textContent = `${count} YouTube tabs detected`;
    }
  }

  // ─── Background Communication ──────────────────────────────────────────────

  /**
   * Request current state from background on popup open.
   */
  chrome.runtime.sendMessage({ type: 'YFP_GET_STATUS' }, (response) => {
    if (chrome.runtime.lastError || !response) {
      // Background not running — read from storage as fallback
      chrome.storage.local.get('enabled', ({ enabled = true }) => {
        applyState(enabled, 0);
      });
      return;
    }

    const { enabled, youtubeTabs } = response;
    applyState(enabled ?? true, youtubeTabs?.length ?? 0);
  });

  /**
   * Listen for live state changes pushed from the background script.
   */
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'YFP_STATE_CHANGED') {
      // Re-fetch full status to get accurate tab counts
      chrome.runtime.sendMessage({ type: 'YFP_GET_STATUS' }, (response) => {
        if (response) {
          applyState(response.enabled ?? true, response.youtubeTabs?.length ?? 0);
        }
      });
    }
  });

  // ─── Toggle Interaction ────────────────────────────────────────────────────

  toggle.addEventListener('change', () => {
    const newEnabled = toggle.checked;

    // Optimistic UI update
    applyState(newEnabled, 0); // Tab count will refresh from background

    chrome.runtime.sendMessage(
      { type: 'YFP_TOGGLE_ENABLED', enabled: newEnabled },
      (response) => {
        if (chrome.runtime.lastError || !response) {
          // Fallback: write directly to storage
          chrome.storage.local.set({ enabled: newEnabled });
          return;
        }
        // Re-fetch accurate tab count
        chrome.runtime.sendMessage({ type: 'YFP_GET_STATUS' }, (res) => {
          if (res) applyState(res.enabled, res.youtubeTabs?.length ?? 0);
        });
      }
    );
  });

  // ─── Keyboard Accessibility ────────────────────────────────────────────────

  toggle.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle.click();
    }
  });

})();
