/**
 * content/hide.js
 *
 * Applies the rules from content/rules.js.
 *
 * Why matches are collapsed to 1px instead of display:none: an element
 * with display:none never "scrolls into view", so a feed that loads more
 * posts when its last items appear can stop loading. A 1px invisible box
 * takes almost no space but can still be observed.
 */

(function () {
  const RULES = window.__fbFocusRules || [];
  let settings = {};
  let debugOutline = false;
  const hiddenDisplayState = new WeakMap();

  // --- applying / un-applying ------------------------------------------------

  const COLLAPSE = {
    display: "block",
    visibility: "hidden",
    height: "1px",
    "min-height": "0px",
    "max-height": "1px",
    overflow: "hidden",
    "margin-top": "0px",
    "margin-bottom": "0px",
    "padding-top": "0px",
    "padding-bottom": "0px",
  };

  function collapse(el) {
    if (!hiddenDisplayState.has(el)) {
      hiddenDisplayState.set(el, Object.keys(COLLAPSE).map((p) =>
        [p, el.style.getPropertyValue(p), el.style.getPropertyPriority(p)]));
    }
    Object.entries(COLLAPSE).forEach(([p, v]) => el.style.setProperty(p, v, "important"));
  }

  // Works even if we have no saved copy (e.g. Facebook cloned the node).
  function restore(el) {
    const saved = hiddenDisplayState.get(el);
    Object.keys(COLLAPSE).forEach((p) => el.style.removeProperty(p));
    (saved || []).forEach(([p, v, priority]) => v && el.style.setProperty(p, v, priority));
    hiddenDisplayState.delete(el);
  }

  function hideElement(el, ruleKey, label) {
    // Never hide the feed itself: that blanks the page and stops loading.
    if (el === document.body || el === document.documentElement || actionSummary(el).several) return;
    el.setAttribute("data-ff-hidden-by", ruleKey);
    if (debugOutline) {
      restore(el);
      el.setAttribute("data-ff-debug-label", label);
    } else {
      el.removeAttribute("data-ff-debug-label");
      collapse(el);
    }
  }

  // Undo everything, then re-apply what is still enabled. This also covers
  // an element matched by two rules.
  function resetAndRun() {
    document.querySelectorAll("[data-ff-hidden-by]").forEach((el) => {
      el.removeAttribute("data-ff-hidden-by");
      el.removeAttribute("data-ff-debug-label");
      restore(el);
    });
    runAllRules(document.body);
  }

  function runRule(rule, root) {
    if (!settings[rule.key]) return;
    let units = [];
    try {
      units = rule.find(root) || [];
    } catch (e) {
      // A rule throwing should never break the others.
      console.warn("[FB Focus] rule failed:", rule.key, e);
      return;
    }
    units.forEach((el) => hideElement(el, rule.key, rule.label));
  }

  function runAllRules(root) {
    RULES.forEach((rule) => runRule(rule, root));
  }

  // --- settings sync --------------------------------------------------------

  async function loadSettings() {
    const { settings: stored } = await browser.storage.local.get("settings");
    return stored || {};
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    settings = changes.settings.newValue || {};
    debugOutline = !!settings.debugOutline;
    document.documentElement.toggleAttribute("data-ff-debug", debugOutline);
    resetAndRun();
  });

  // --- mutation observer ----------------------------------------------------

  const pendingNodes = new Set();
  const PAGE_SCAN_MS = 100;
  let microtaskScheduled = false;
  let pageScanTimer = null;
  let lastPageScan = 0;

  function isInDesiredState(el) {
    const collapsed =
      el.style.getPropertyValue("visibility") === "hidden" &&
      el.style.getPropertyValue("height") === "1px";
    return debugOutline ? !collapsed : collapsed;
  }

  // Facebook adds a post as many nested nodes. Scanning each one separately
  // repeats the same work many times, so keep only the outermost nodes.
  function outermost(nodes) {
    return nodes.filter((n) => {
      if (!n.isConnected) return false;
      for (let p = n.parentElement; p; p = p.parentElement) {
        if (nodes.includes(p)) return false;
      }
      return true;
    });
  }

  function runPageRules() {
    lastPageScan = performance.now();
    RULES.filter((r) => r.scope === "document").forEach((r) => runRule(r, document.body));
  }

  function scheduleRun() {
    if (!microtaskScheduled) {
      microtaskScheduled = true;
      queueMicrotask(() => {
        microtaskScheduled = false;
        const nodes = outermost(Array.from(pendingNodes));
        pendingNodes.clear();
        const nodeRules = RULES.filter((r) => r.scope !== "document");
        nodes.forEach((node) => nodeRules.forEach((r) => runRule(r, node)));
      });
    }
    // Page-wide rules: first run happens almost immediately (so a post is
    // collapsed before it is visibly painted), then at most every 100 ms.
    if (!pageScanTimer) {
      const wait = Math.max(0, PAGE_SCAN_MS - (performance.now() - lastPageScan));
      pageScanTimer = setTimeout(() => {
        pageScanTimer = null;
        runPageRules();
      }, wait);
    }
  }

  function startObserver() {
    const observer = new MutationObserver((mutations) => {
      let added = false;
      for (const m of mutations) {
        if (m.type === "attributes") {
          const el = m.target;
          // Only re-apply if Facebook undid our style. Re-applying blindly
          // changes "style" again and loops forever.
          const ruleKey = el.getAttribute("data-ff-hidden-by");
          if (ruleKey && !isInDesiredState(el)) {
            const rule = RULES.find((c) => c.key === ruleKey);
            hideElement(el, ruleKey, rule ? rule.label : "");
          }
          continue;
        }
        m.addedNodes.forEach((n) => {
          const el = n.nodeType === Node.ELEMENT_NODE ? n : n.parentElement;
          if (el) {
            pendingNodes.add(el);
            added = true;
          }
        });
      }
      if (added) scheduleRun();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    });
  }

  // --- boot ------------------------------------------------------------------

  async function init() {
    settings = await loadSettings();
    debugOutline = !!settings.debugOutline;
    document.documentElement.toggleAttribute("data-ff-debug", debugOutline);

    const start = () => {
      runAllRules(document.body);
      lastPageScan = performance.now();
      startObserver();
    };

    if (document.body) {
      start();
    } else {
      document.addEventListener("DOMContentLoaded", start, { once: true });
    }
  }

  init();
})();
