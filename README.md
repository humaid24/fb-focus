# FB Focus

A Firefox extension that makes Facebook calmer and keeps your time on it in check. It is built for **Firefox for Android** and also runs on desktop Firefox.

It is inspired by focus tools such as SocialFocus, and works entirely on your device: no accounts, no servers, no tracking.

<p align="center">
  <img src="docs/settings-mobile.png" alt="FB Focus settings page on a phone" width="320">
</p>

> **Not affiliated with Meta.** "Facebook" is a trademark of Meta Platforms, Inc. FB Focus is an independent project.

## Features

| Feature | What it does |
| --- | --- |
| **Daily limit** | Set 1 to 600 minutes per day. When the time is used up, Facebook is covered by a block screen. A "5 more minutes" button lets you snooze, so you decide on purpose instead of being locked out. |
| **Time left label** | A small, faded label at the bottom of Facebook shows how much time remains. It ignores touches, so it never gets in the way of scrolling or tapping. Can be turned off. |
| **Hide stories** | Removes the stories row at the top of the feed. |
| **Hide reels & short videos** | Removes reels and short-video sections from the feed. |
| **Hide sponsored posts** | Removes ads from the feed. |
| **Hide posts from people you don't follow** | Removes posts whose header has a **Follow**, **Add friend** or **Join** button. |
| **Hide suggested groups** | Removes "Groups you may like" sections. |
| **Hide people you may know** | Removes friend suggestions from the feed. |
| **Outline mode** | A troubleshooting switch: draws a labelled red box around what each option matches instead of hiding it. |

Everything is configured on **one responsive page** that works on phones and wide screens, in light and dark mode.

## Install

### From Firefox Add-ons (recommended)

Install it from the Firefox Add-ons page: [fb-focus](https://addons.mozilla.org/en-US/firefox/addon/fb-focus/).

On Firefox for Android, open the **menu → Add-ons**, find FB Focus and tap **+**. The add-on must be available to Firefox for Android on the listing for it to show up there.

### From source (for testing or development)

See [Development](#development) below.

## Using it

- **Open the settings:** tap the FB Focus toolbar button, or go to **menu → Add-ons → FB Focus → Settings**. On Firefox for Android the toolbar button is inside the **Extensions** item of the main menu.
- Changes apply immediately. Open Facebook tabs update without a reload.
- Turning an option off brings the hidden content back.

## How it works

Understanding the approach makes it much easier to fix when Facebook changes its layout.

### Finding things without class names

Facebook's CSS class names are generated and change with almost every release, so selectors built on them break within days. FB Focus looks for things people can see instead: a "Stories" heading, a button reading "Follow", the Like / Comment / Share bar, `aria-label` text, link patterns such as `/reel/`. These rules live in [`content/rules.js`](content/rules.js).

### Deciding what a "post" is

A post is the smallest block that contains a header marker (such as a **Follow** button) **and** its Like / Comment / Share bar. FB Focus climbs from the button until it has found that bar. It supports posts where everything sits inside one wrapper and posts where header, body and action bar are siblings. It will never pick a block that holds the bar several times, because that is the feed itself.

### Hiding without breaking infinite scroll

Matches are **not** removed or set to `display: none`. They are collapsed to an invisible 1 px strip. A `display: none` element can never scroll into view, and Facebook uses elements scrolling into view to decide when to load more posts, so removing them can leave the feed blank after a few posts. A 1 px strip still triggers loading.

The original inline styles are saved and restored, so turning an option off puts everything back exactly as it was.

### Staying fast

- New page content is scanned in batches. Overlapping additions are merged so the same area is not scanned repeatedly.
- Rules that need the whole page run at most every 100 ms.
- The extension only watches for new nodes and changes to inline `style`. It does not watch text changes.
- It re-applies its own styles only if Facebook removed them, which avoids endless update loops.

### Counting time

- A content script sends a heartbeat every 5 seconds **only while the tab is visible and you touched, scrolled or typed within the last 20 seconds.** A tab left open in the background does not use up your time.
- The background script adds time to a counter stored per day. The counter is saved on every heartbeat because Android may stop background scripts at any moment.
- A new day starts by comparing dates, not with a timer, so a missed timer can't cause problems.
- Several open Facebook tabs are counted once, not once per tab.

## Permissions and privacy

| Permission | Why |
| --- | --- |
| `*://*.facebook.com/*` | To hide sections and show the time label on Facebook pages. |
| `storage` | To save your settings and today's time on your device. |

- FB Focus makes **no network requests** and collects **no data** (`data_collection_permissions: none`).
- Settings and usage are stored only in Firefox's local extension storage on your device.
- It does not read, copy or send your posts, messages or any Facebook content. Page text is only compared against short labels on your device.
- Uninstalling the extension deletes its stored data.

## Known limitations

- **Language:** labels are matched in **English** (for example "Follow", "Add friend", "Sponsored"). Other languages need entries added to [`content/rules.js`](content/rules.js).
- **Facebook changes:** Facebook changes its pages often. An option may stop catching something after an update. Outline mode and the [Contributing](#contributing) section explain how to fix it.
- **Sponsored posts** are the hardest to detect, because Facebook deliberately obscures the "Sponsored" label in some layouts.
- **Mostly tested on** the mobile website (`m.facebook.com`) in Firefox for Android. The desktop site has a different structure, so results may vary.
- **The limit is for self-control, not security.** You can snooze, reset today's time, or turn the limit off in settings. Clearing the browser's data resets the counter.
- **Time is per device.** Nothing is synced between your devices.
- The extension only affects **facebook.com in Firefox**. It does not limit the Facebook or Messenger apps.

## Development

No build step: the files in this repository are the extension.

### Requirements

- [Node.js](https://nodejs.org/) 18 or newer
- Firefox (desktop) for quick tests
- For a phone: Firefox for Android, [`adb`](https://developer.android.com/tools/releases/platform-tools) and a USB cable

### Install tools and check the code

```bash
npm install
npm run lint
```

### Run on desktop Firefox

```bash
npm run start:desktop
```

Use responsive design mode with a mobile user agent to see `m.facebook.com`.

### Run on Firefox for Android

1. On the phone: **Settings → About phone**, tap **Build number** 7 times, then in **Developer options** turn on **USB debugging**.
2. In **Firefox for Android → Settings → Remote debugging via USB**, turn it on. (This is separate from Android's own USB debugging and is the most common reason for a "Timeout while waiting for the Android Firefox Debugger Socket" error.)
3. Connect the phone and check that it shows up:

   ```bash
   adb devices
   ```

   It must say `device`, not `unauthorized`. If it says `unauthorized`, accept the prompt on the phone.
4. Keep Firefox open on the phone and run (use your device ID from step 3):

   ```bash
   npx web-ext run --target=firefox-android --adb-device <device-id> --firefox-apk org.mozilla.firefox
   ```

   The extension reloads automatically when you save a file.

To see the console of a page on the phone, open `about:debugging` in desktop Firefox, choose the phone and click **Inspect** next to the Facebook tab. After the extension reloads, **reload the Facebook tab** too so it uses the new code.

### Project structure

```
.
├── manifest.json            Extension manifest (Manifest V2)
├── background.js            Settings, daily usage counter, limit and snooze logic
├── content/
│   ├── rules.js             Rules: how each section or post is found
│   ├── hide.js              Applies the rules, watches the page, collapses matches
│   ├── hide.css             Outline mode and time-left label styles
│   └── limit-overlay.js     Heartbeat, time-left label, limit block screen
├── options/                 The single settings page (HTML, CSS, JS)
├── icons/
├── docs/                    README images (not shipped in the add-on)
└── package.json             Scripts for lint, build and run
```

### Settings reference

Stored under `settings` in `storage.local`. Defaults live in [`background.js`](background.js).

| Key | Default | Meaning |
| --- | --- | --- |
| `hideStories` | `true` | Hide stories |
| `hideReels` | `true` | Hide reels and short videos |
| `hideSponsored` | `true` | Hide sponsored posts |
| `hidePeopleToFollow` | `true` | Hide posts from people, pages and groups you don't follow |
| `hideSuggestedGroups` | `true` | Hide suggested groups |
| `hidePeopleYouMayKnow` | `true` | Hide people you may know |
| `dailyLimitEnabled` | `true` | Turn the daily limit on or off |
| `dailyLimitMinutes` | `30` | Minutes per day (1 to 600) |
| `showTimeLeft` | `true` | Show the faded time-left label |
| `debugOutline` | `false` | Outline matches instead of hiding them |

## Contributing

The most useful contribution is keeping the rules working as Facebook changes.

**An option stops catching something:**

1. Turn on **Outline instead of hide** in the settings.
2. Reload Facebook. Matches get a red box with a label. Check what is outlined, and what is not.
3. Inspect the missed element (see *Run on Firefox for Android*) and find something stable to match on: visible text, an `aria-label`, a link pattern, a button role. Avoid generated class names.
4. Edit the matching function in [`content/rules.js`](content/rules.js).
5. Run `npm run lint`, and test with the outline on **and** off. Scroll at least 20 posts to make sure more posts still load.

**Adding a language:** add the translated labels next to the English ones in `content/rules.js`. Keep matches exact (a whole button label, for example) so ordinary post text is never hidden by accident.

**When reporting a bug,** please include the Firefox version, whether you use `m.facebook.com` or `www.facebook.com`, and a screenshot with outline mode on. Remove names and photos of other people before sharing anything.


## Changelog

**0.5.0**
- One responsive settings page replaces the separate popup and options page.
- New: faded, touch-through "time left" label, with an on/off switch.
- New: option to switch the daily limit off, quick-pick minute chips, and a reset for today's time.
- Fewer repeated page scans while scrolling.

**0.4.0**
- Matches collapse to 1 px instead of `display: none`, so infinite scroll keeps loading.
- Turning an option off, or toggling outline mode, restores hidden content reliably.

**0.3.0**
- Posts are detected by their Like / Comment / Share bar. "Add friend" and "Join" headers are now caught.
- Fixed an endless style-update loop that made scrolling stutter.

**0.1.0**
- First version.

## License

[MIT](LICENSE). Copyright © Humaid Ugboc Abuzinjal..
