/**
 * background.js
 *
 * Single source of truth for:
 *  - settings (storage.local: "settings")
 *  - the daily usage ledger (storage.local: "usage")
 *
 * Why storage.local and not memory: Firefox for Android can kill this
 * page at any time. Every heartbeat is saved immediately, so a respawned
 * background page continues exactly where the old one stopped.
 *
 * Why compare dates instead of using a midnight alarm: an alarm can be
 * missed while the page is asleep. Checking the date on every heartbeat
 * can't be missed.
 *
 * Why settings are changed here (updateSettings) and not by each page:
 * the options page and every Facebook tab would otherwise read, modify
 * and write the same object and overwrite each other.
 */

const HEARTBEAT_INTERVAL_SECONDS = 5;
// Accept one heartbeat per interval across all tabs, so two open Facebook
// tabs don't count time twice.
const DEDUP_WINDOW_MS = HEARTBEAT_INTERVAL_SECONDS * 1000 - 500;

const MIN_LIMIT_MINUTES = 1;
const MAX_LIMIT_MINUTES = 600;

const DEFAULT_SETTINGS = {
  hideStories: true,
  hideReels: true,
  hideSponsored: true,
  hidePeopleToFollow: true,
  hideSuggestedGroups: true,
  hidePeopleYouMayKnow: true,
  dailyLimitEnabled: true,
  dailyLimitMinutes: 30,
  showTimeLeft: true,
  debugOutline: false,
};

let lastAcceptedHeartbeatAt = 0;

function todayKey() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

async function getSettings() {
  const { settings } = await browser.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function updateSettings(patch) {
  const current = await getSettings();
  for (const [key, value] of Object.entries(patch || {})) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    if (typeof value !== typeof DEFAULT_SETTINGS[key]) continue;
    if (key === "dailyLimitMinutes") {
      const minutes = Math.round(value);
      if (!Number.isFinite(minutes)) continue;
      current[key] = Math.min(MAX_LIMIT_MINUTES, Math.max(MIN_LIMIT_MINUTES, minutes));
    } else {
      current[key] = value;
    }
  }
  await browser.storage.local.set({ settings: current });
  return limitStatus();
}

function freshUsage() {
  return { date: todayKey(), seconds: 0, snoozeSecondsExtra: 0 };
}

async function getUsage() {
  const { usage } = await browser.storage.local.get("usage");
  if (!usage || usage.date !== todayKey()) {
    const fresh = freshUsage();
    await browser.storage.local.set({ usage: fresh });
    return fresh;
  }
  return usage;
}

async function limitStatus() {
  const [settings, usage] = await Promise.all([getSettings(), getUsage()]);
  const limitSeconds = settings.dailyLimitMinutes * 60 + (usage.snoozeSecondsExtra || 0);
  const enabled = settings.dailyLimitEnabled && settings.dailyLimitMinutes > 0;
  return {
    usedSeconds: usage.seconds,
    limitSeconds,
    remainingSeconds: Math.max(0, limitSeconds - usage.seconds),
    enabled,
    limitReached: enabled && usage.seconds >= limitSeconds,
    settings,
  };
}

async function handleHeartbeat() {
  const now = Date.now();
  const usage = await getUsage();
  if (now - lastAcceptedHeartbeatAt >= DEDUP_WINDOW_MS) {
    lastAcceptedHeartbeatAt = now;
    usage.seconds += HEARTBEAT_INTERVAL_SECONDS;
    await browser.storage.local.set({ usage });
  }
  return limitStatus();
}

async function handleSnooze(minutes) {
  const usage = await getUsage();
  usage.snoozeSecondsExtra = (usage.snoozeSecondsExtra || 0) + minutes * 60;
  await browser.storage.local.set({ usage });
  return limitStatus();
}

async function handleResetToday() {
  await browser.storage.local.set({ usage: freshUsage() });
  return limitStatus();
}

browser.runtime.onMessage.addListener((message) => {
  switch (message && message.type) {
    case "heartbeat":
      return handleHeartbeat();
    case "getStatus":
      return limitStatus();
    case "snooze":
      return handleSnooze(message.minutes || 5);
    case "updateSettings":
      return updateSettings(message.patch);
    case "resetToday":
      return handleResetToday();
    default:
      return undefined;
  }
});

// One page holds every option. Tapping the toolbar button opens it.
browser.browserAction.onClicked.addListener(() => browser.runtime.openOptionsPage());

browser.runtime.onInstalled.addListener(async () => {
  const { settings } = await browser.storage.local.get("settings");
  // Keep the user's choices on update, add any new options with defaults.
  await browser.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...(settings || {}) } });
  await getUsage();
});
