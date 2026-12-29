/**
 * options/options.js
 *
 * The only settings page. All changes are sent to the background script
 * (updateSettings), which merges and saves them, so nothing here can
 * overwrite a change made somewhere else.
 */

const PRESETS = [15, 30, 45, 60, 90, 120];
const MIN = 1;
const MAX = 600;

const $ = (id) => document.getElementById(id);
const switches = Array.from(document.querySelectorAll("input.switch[data-key]"));
const minutesInput = $("minutes");

let current = null; // latest status from the background script
let saveTimer = null;
let toastTimer = null;

function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1400);
}

function send(message) {
  return browser.runtime.sendMessage(message);
}

function formatMinutes(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

// --- drawing ------------------------------------------------------------------

function render(status) {
  current = status;
  const s = status.settings;

  switches.forEach((input) => {
    input.checked = !!s[input.dataset.key];
  });

  // Don't overwrite the number while the user is typing in it.
  if (document.activeElement !== minutesInput) minutesInput.value = s.dailyLimitMinutes;

  $("chips").querySelectorAll("button").forEach((b) => {
    b.setAttribute("aria-pressed", String(Number(b.dataset.minutes) === s.dailyLimitMinutes));
  });

  // Limit controls make no sense while the limit is off.
  $("minutes-row").classList.toggle("off", !s.dailyLimitEnabled);
  $("badge-row").classList.toggle("off", !s.dailyLimitEnabled);

  const used = formatMinutes(status.usedSeconds);
  if (status.enabled) {
    const pct = Math.min(100, (status.usedSeconds / status.limitSeconds) * 100);
    $("fill").style.width = `${pct}%`;
    $("bar").classList.toggle("over", status.limitReached);
    $("bar").setAttribute("aria-valuenow", String(Math.round(pct)));
    $("bar").hidden = false;
    $("left").textContent = status.limitReached
      ? "Limit reached"
      : `${formatMinutes(status.remainingSeconds)} left`;
    $("used").textContent = `${used} used of ${formatMinutes(status.limitSeconds)}`;
  } else {
    $("bar").hidden = true;
    $("left").textContent = `${used} used`;
    $("used").textContent = "No daily limit is set";
  }
}

async function refresh() {
  render(await send({ type: "getStatus" }));
}

// --- changing settings --------------------------------------------------------

async function save(patch) {
  render(await send({ type: "updateSettings", patch }));
}

function clamp(n) {
  return Math.min(MAX, Math.max(MIN, Math.round(n)));
}

function setMinutes(n) {
  if (!Number.isFinite(n)) return;
  const minutes = clamp(n);
  minutesInput.value = minutes;
  save({ dailyLimitMinutes: minutes });
}

switches.forEach((input) => {
  input.addEventListener("change", () => save({ [input.dataset.key]: input.checked }));
});

PRESETS.forEach((minutes) => {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.minutes = String(minutes);
  b.textContent = minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;
  b.addEventListener("click", () => setMinutes(minutes));
  $("chips").appendChild(b);
});

$("minus").addEventListener("click", () => setMinutes(Number(minutesInput.value) - 5));
$("plus").addEventListener("click", () => setMinutes(Number(minutesInput.value) + 5));

// Wait for a pause in typing before saving, so "4" then "45" doesn't save 4.
minutesInput.addEventListener("input", () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (minutesInput.value !== "") setMinutes(Number(minutesInput.value));
  }, 600);
});
minutesInput.addEventListener("blur", () => {
  clearTimeout(saveTimer);
  if (minutesInput.value === "") minutesInput.value = current.settings.dailyLimitMinutes;
  else setMinutes(Number(minutesInput.value));
});

$("reset").addEventListener("click", async () => {
  render(await send({ type: "resetToday" }));
  toast("Today's time was reset");
});

// --- live updates -------------------------------------------------------------

// Time used changes while you scroll on Facebook; keep the numbers current.
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.usage || changes.settings)) refresh();
});

$("version").textContent = `v${browser.runtime.getManifest().version}`;
refresh();
