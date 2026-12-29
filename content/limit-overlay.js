/**
 * content/limit-overlay.js
 *
 * - Sends a heartbeat to the background script so it can count usage.
 * - Shows a full-screen block once the daily limit is reached.
 * - Shows a small, faded "time left" label while a limit is active.
 *
 * Why heartbeats need visibility + recent touch: a Facebook tab left open
 * in the background must not use up the daily time.
 */

(function () {
  const HEARTBEAT_MS = 5000;
  const INTERACTION_WINDOW_MS = 20000; // "recent" = touched in the last 20 s

  let lastInteractionAt = Date.now();
  let overlayEl = null;
  let badgeEl = null;
  let refreshTimer = null;

  ["scroll", "touchstart", "pointerdown", "keydown", "wheel"].forEach((evt) => {
    document.addEventListener(
      evt,
      () => {
        lastInteractionAt = Date.now();
      },
      { passive: true, capture: true }
    );
  });

  function isActivelyUsed() {
    return (
      document.visibilityState === "visible" &&
      Date.now() - lastInteractionAt < INTERACTION_WINDOW_MS
    );
  }

  // --- time-left label -------------------------------------------------------

  function formatTimeLeft(seconds) {
    if (seconds < 60) return "<1 min left";
    const minutes = Math.ceil(seconds / 60);
    if (minutes < 60) return `${minutes} min left`;
    const h = Math.floor(minutes / 60);
    const m = String(minutes % 60).padStart(2, "0");
    return `${h} h ${m} min left`;
  }

  function showBadge(text) {
    if (!badgeEl) {
      badgeEl = document.createElement("div");
      badgeEl.id = "ff-time-left";
      badgeEl.setAttribute("aria-hidden", "true");
    }
    // Only touch the page when the text really changes (about once a minute).
    if (badgeEl.textContent !== text) badgeEl.textContent = text;
    if (!badgeEl.isConnected) document.documentElement.appendChild(badgeEl);
  }

  function removeBadge() {
    if (badgeEl) {
      badgeEl.remove();
      badgeEl = null;
    }
  }

  // --- block screen ----------------------------------------------------------

  function showOverlay(usedSeconds, limitSeconds) {
    if (overlayEl) return;
    const usedMin = Math.round(usedSeconds / 60);
    const limitMin = Math.round(limitSeconds / 60);

    // createElement/textContent instead of innerHTML: no string is ever
    // parsed as HTML.
    overlayEl = document.createElement("div");
    overlayEl.id = "ff-limit-overlay";

    const heading = document.createElement("h1");
    heading.textContent = "Daily Facebook limit reached";

    const message = document.createElement("p");
    message.textContent = `You've used ${usedMin} of ${limitMin} minutes today.`;

    const snoozeBtn = document.createElement("button");
    snoozeBtn.type = "button";
    snoozeBtn.id = "ff-snooze-btn";
    snoozeBtn.textContent = "Give me 5 more minutes";

    overlayEl.append(heading, message, snoozeBtn);
    document.documentElement.appendChild(overlayEl);

    snoozeBtn.addEventListener("click", async () => {
      const status = await browser.runtime.sendMessage({ type: "snooze", minutes: 5 });
      applyStatus(status);
    });
  }

  function hideOverlay() {
    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
  }

  // --- status ----------------------------------------------------------------

  function applyStatus(status) {
    if (!status) return;
    if (status.limitReached) {
      removeBadge();
      showOverlay(status.usedSeconds, status.limitSeconds);
      return;
    }
    hideOverlay();
    if (status.enabled && status.settings && status.settings.showTimeLeft) {
      showBadge(formatTimeLeft(status.remainingSeconds));
    } else {
      removeBadge();
    }
  }

  async function ask(type) {
    try {
      applyStatus(await browser.runtime.sendMessage({ type }));
    } catch (e) {
      // Background page not reachable right now; try again on the next tick.
    }
  }

  function tick() {
    ask(isActivelyUsed() ? "heartbeat" : "getStatus");
  }

  // React at once when options change or the usage is reset on the options page.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const usage = changes.usage;
    const usageReset =
      usage &&
      usage.oldValue &&
      usage.newValue &&
      (usage.newValue.seconds < usage.oldValue.seconds ||
        usage.newValue.snoozeSecondsExtra !== usage.oldValue.snoozeSecondsExtra);
    if (!changes.settings && !usageReset) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => ask("getStatus"), 150);
  });

  // Check immediately so an exhausted limit blocks the page before the feed shows.
  ask("getStatus");
  setInterval(tick, HEARTBEAT_MS);
})();
