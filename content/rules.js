/**
 * content/rules.js
 *
 * The selector registry: one entry per hideable feature.
 *
 * Why not hard-coded CSS class selectors:
 * Facebook ships hashed, auto-generated class names (e.g. "x1n2onr6")
 * that change on every deploy. Those selectors break within days.
 * Instead each rule describes a *marker* — stable-ish text, an aria
 * label, or a link pattern — and a way to climb from that marker up
 * to the enclosing feed-unit container that should be hidden.
 *
 * Markers are listed per-language. Start with English; add more
 * locales by adding entries to the `text` / `aria` arrays below.
 *
 * This file only describes *how to find* things. content/hide.js
 * is what walks the DOM and applies these rules.
 */

// Generic helper: starting from a marker element, climb parents until
// we hit something that looks like a top-level feed unit (i.e. its
// parent is a long list of similar siblings), capped at `maxHops` so
// a bad match can't accidentally hide the whole page.
function climbToFeedUnit(markerEl, maxHops = 8) {
  let node = markerEl;
  for (let i = 0; i < maxHops; i++) {
    if (!node || !node.parentElement) break;
    const parent = node.parentElement;
    // Heuristic: a feed unit's parent usually has several children
    // that are each a similar-sized block (the rest of the feed).
    if (parent.children.length >= 3 && looksLikeFeedList(parent)) {
      return node;
    }
    node = parent;
  }
  return markerEl; // fall back to hiding just the marker's element
}

function climbToStoriesUnit(markerEl) {
  let node = markerEl;
  for (let i = 0; i < 12 && node && node.parentElement; i++) {
    if (
      node.matches &&
      node.matches(
        '[data-mcomponent="MContainer"].m.displayed'
      )
    ) {
      return node;
    }

    const scroller = node.matches
      ? node.querySelector('[data-is-h-scrollable="true"]')
      : null;
    if (scroller && node.matches('[data-mcomponent="MContainer"]')) {
      let outer = node;
      let parent = node.parentElement;
      while (
        parent &&
        parent.contains(scroller) &&
        parent.matches &&
        parent.matches('[data-mcomponent="MContainer"]') &&
        parent.clientHeight <= 300
      ) {
        outer = parent;
        parent = parent.parentElement;
      }
      if (outer.matches(".m.displayed")) return outer;
    }

    node = node.parentElement;
  }

  return climbToFeedUnit(markerEl);
}

function climbToNamedSection(markerEl) {
  let node = markerEl;
  for (let i = 0; i < 12 && node && node.parentElement; i++) {
    if (
      node.matches &&
      node.matches('[data-mcomponent="MContainer"].m.displayed')
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return climbToFeedUnit(markerEl);
}

// Post detection. A header button such as "Follow" sits inside a small row,
// so "the parent has 3+ divs" stops far too early. A post is better defined
// by what it contains: it ends with a Like / Comment / Share bar.
const POST_MARKER_RE = /^\+?\s*(follow|add friend|join|join group)$/i;
const ACTION_RE = /^(like|comment|share)\b/i;
const BUTTONS = '[role="button"], button';

function buttonLabels(button) {
  return [button.getAttribute("aria-label"), button.textContent]
    .map((t) => (t || "").replace(/[^\p{L}\p{N}+ ]/gu, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

// How many different action types (like/comment/share) an element holds,
// and whether any type repeats (which means it spans several posts).
function actionSummary(el) {
  const counts = { like: 0, comment: 0, share: 0 };
  const buttons = Array.from(el.querySelectorAll(BUTTONS));
  if (el.matches(BUTTONS)) buttons.push(el);
  buttons.forEach((b) => {
    const hit = buttonLabels(b).map((t) => t.match(ACTION_RE)).find(Boolean);
    if (hit) counts[hit[1].toLowerCase()]++;
  });
  const values = Object.values(counts);
  return {
    kinds: values.filter(Boolean).length,
    several: values.filter((n) => n > 1).length >= 2,
  };
}

function hasPostMarker(el) {
  return Array.from(el.querySelectorAll(BUTTONS)).some((b) =>
    buttonLabels(b).some((t) => POST_MARKER_RE.test(t))
  );
}

// Returns every element that makes up the post, or [] if unsure.
function findPostElements(marker, maxHops = 20) {
  // Layout A: one wrapper holds header, body and action bar.
  let node = marker.parentElement;
  for (let i = 0; i < maxHops && node && node !== document.body; i++) {
    const summary = actionSummary(node);
    if (summary.several) break; // reached the feed itself
    if (summary.kinds >= 2) return [node];
    node = node.parentElement;
  }
  // Layout B: header, body and action bar are siblings in one flat list.
  node = marker;
  for (let i = 0; i < maxHops && node.parentElement && node !== document.body; i++) {
    const group = [node];
    let next = node.nextElementSibling;
    while (next && group.length < 8 && !hasPostMarker(next)) {
      group.push(next);
      const summary = actionSummary(next);
      if (summary.several) break;
      if (summary.kinds >= 2) return group;
      next = next.nextElementSibling;
    }
    node = node.parentElement;
  }
  return [];
}

function findPostMarkers(root) {
  return Array.from(root.querySelectorAll(BUTTONS)).filter((b) =>
    buttonLabels(b).some((t) => POST_MARKER_RE.test(t))
  );
}

function isProfileOrPageRoute() {
  const path = (document.location.pathname || "/").toLowerCase();
  if (
    path === "/" ||
    path === "/home.php" ||
    path === "/feed" ||
    path === "/bookmarks" ||
    path.startsWith("/watch") ||
    path.startsWith("/reel")
  ) {
    return false;
  }
  if (
    path.startsWith("/groups") ||
    path.startsWith("/marketplace") ||
    path.startsWith("/stories")
  ) {
    return false;
  }
  if (path === "/profile.php") return true;
  if (path.split("/").filter(Boolean).length === 1) return true;
  return /\/[^/]+\/(?:posts|reels|photos|videos|about|friends|groups|likes)(?:\/|$)/.test(
    path
  );
}

function looksLikeFeedList(el) {
  // Cheap heuristic: most children are <div>s of roughly similar height.
  const divChildren = Array.from(el.children).filter(
    (c) => c.tagName === "DIV"
  );
  return divChildren.length >= 3;
}

function textMatches(el, phrases) {
  const text = (el.textContent || "").trim();
  if (!text || text.length > 60) return false; // avoid matching huge containers
  return phrases.some((p) => text.toLowerCase() === p.toLowerCase());
}

function findByText(root, phrases, tag = "*") {
  const results = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  let node = walker.currentNode;
  while (node) {
    if (
      (tag === "*" || node.tagName === tag) &&
      textMatches(node, phrases)
    ) {
      results.push(node);
    }
    node = walker.nextNode();
  }
  return results;
}

function findByTextPattern(root, pattern, tag = "*") {
  const results = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  let node = walker.currentNode;
  while (node) {
    if (
      node.nodeType === Node.ELEMENT_NODE &&
      (tag === "*" || node.tagName === tag)
    ) {
      const text = (node.textContent || "").trim();
      if (text && text.length <= 60 && pattern.test(text)) {
        results.push(node);
      }
    }
    node = walker.nextNode();
  }
  return results;
}

function findByAria(root, phrases) {
  const sel = phrases
    .map((p) => `[aria-label="${p}" i]`)
    .join(",");
  try {
    return Array.from(root.querySelectorAll(sel));
  } catch {
    return [];
  }
}

function findByAriaPattern(root, pattern) {
  return Array.from(root.querySelectorAll("[aria-label]")).filter((el) =>
    pattern.test(el.getAttribute("aria-label") || "")
  );
}

function findByHrefPattern(root, patterns) {
  const anchors = Array.from(root.querySelectorAll("a[href]"));
  return anchors.filter((a) => patterns.some((re) => re.test(a.href)));
}

// Each rule: key must match a boolean in background.js DEFAULT_SETTINGS.
const RULES = [
  {
    key: "hideStories",
    label: "Stories",
    find(root) {
      const headings = [
        ...findByText(root, ["Stories"]),
        ...findByAria(root, ["Stories"]),
        ...findByAriaPattern(
          root,
          /\b(create story|view .+\b story\b|.+ unseen stor(?:y|ies))\b/i
        ),
      ];
      return Array.from(
        new Set(headings.map((el) => climbToStoriesUnit(el)))
      );
    },
  },
  {
    key: "hideReels",
    label: "Reels & short videos",
    find(root) {
      if (isProfileOrPageRoute()) return [];
      const headings = [
        ...findByText(root, ["Reels", "Reels and short videos"]),
        ...findByAria(root, ["Reels"]),
      ];
      const links = findByHrefPattern(root, [/\/reel(s)?\//]);
      const units = [...headings, ...links].map((el) =>
        climbToFeedUnit(el)
      );
      return units;
    },
  },
  {
    key: "hideSponsored",
    label: "Sponsored posts",
    find(root) {
      // Most fragile rule: Facebook obfuscates "Sponsored" more on
      // desktop than mobile. Keep both text and link-pattern checks.
      const labels = [
        ...findByText(root, ["Sponsored"]),
        ...findByTextPattern(root, /^sponsored\b\W*$/i),
        ...findByAriaPattern(root, /^sponsored\b/i),
      ];
      const links = findByHrefPattern(root, [/\/ads\//]);
      return Array.from(
        new Set(
          [...labels, ...links].map((el) =>
            climbToNamedSection(el)
          )
        )
      );
    },
  },
  {
    key: "hidePeopleToFollow",
    label: "Post from someone you don't follow",
    // Scans the whole page: a post's action bar can load after its header.
    scope: "document",
    find(root) {
      if (isProfileOrPageRoute()) return [];
      return findPostMarkers(root).flatMap((el) => findPostElements(el));
    },
  },
  {
    key: "hideSuggestedGroups",
    label: "Suggested groups",
    find(root) {
      const headings = [
        ...findByText(root, ["Suggested groups", "Groups you may like"]),
        ...findByAria(root, ["Suggested groups", "Groups you may like"]),
      ];
      const links = findByHrefPattern(root, [
        /\/groups\/discover/,
      ]);
      const candidates = [
        ...headings,
        ...links,
      ];
      return Array.from(
        new Set(candidates.map((el) => climbToNamedSection(el)))
      );
    },
  },
  {
    key: "hidePeopleYouMayKnow",
    label: "People you may know",
    find(root) {
      const headings = [
        ...findByText(root, ["People you may know"]),
        ...findByAria(root, ["People you may know"]),
        ...findByAriaPattern(root, /people you may know/i),
      ];
      return Array.from(
        new Set(headings.map((el) => climbToNamedSection(el)))
      );
    },
  },
];

// Exposed for content/hide.js
window.__fbFocusRules = RULES;
