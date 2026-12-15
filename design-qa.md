# Design & Function QA · v2.3.0

**Date:** 2026-12-15

**Result:** Pass

## Reference and render

- Selected direction: concept 2, “沿着小岛慢慢走”.
- Reference image: [`concept-2.png`](/Users/bruce/.codex/generated_images/01a26929-e14a-72f0-bf25-84abb9651697/exec-33dd4979-b0be-4588-9b96-841b9748f9f1.png) — 852 × 1846 px.
- Rendered screen: [`qa-home-v2.1.jpg`](/Users/bruce/AI/Coding/07-ADHD/previews/qa-home-v2.1.jpg) — 1280 × 908 px.
- App viewport: 390 × 844 CSS px, default home state, child name “小杉”, age band 11–12, after-school preview hour, animations disabled.
- Preview URL: `http://localhost:4175/?screen=home&name=小杉&age=mid&hour=16&noanim=1`.

## Comparison notes

- Kept the selected illustration and “现在 / 接下来” route as the main home visual.
- Moved route copy into the open sand area beside the child figure; softened the image behind text without putting an opaque white card over the path.
- Added a clearer current-step marker, duration, reason, next-step connector, and one prominent start button.
- Carried the same type scale, surfaces, spacing, touch targets, and navigation treatment through the body-state and activity screens.
- At the target phone size, the primary route, start action, memory heading, and first memory row remain visible without scrolling.

## Checks

- `npm run build` — passed.
- `git diff --check` — passed.
- In the local preview, the home action opened the grounding activity; returning to Home showed “继续刚才的观察” and preserved the resume route.
- Checked the body-state chooser at the target device size after the shared visual layer loaded.
- Final service-worker cache is `qgi-v18`; the earlier cached-style issue is resolved in the clean preview origin.

## Function smoke check

**Scope:** local preview at `localhost:4175`, isolated from the app's normal origin. Core timer flows used the accelerated demo option; they were not allowed to run for their full real-world duration.

- All 14 registered screens opened through their screen routes.
- Body-state selection → grounding steps → completion → next home suggestion worked.
- SOS opened the grounding page and quiet mode could be switched off again.
- Breath could be stopped early without claiming that all 3 cycles were complete. Leaving and returning through Home kept its phase and progress.
- Movement choice and timer progress survived Home → resume.
- Task splitting produced steps; applying one, marking a chip, and resuming kept the chosen task, chip, and timer progress.
- Rest alternative selection and early finish reached the wind-down page; a checked wind-down item remained checked after Home → resume.
- Build, JavaScript syntax check, and `git diff --check` passed after the fixes.

**Not fully verified:** parent-gate timing and settings persistence, import/export round-trip, generated report copy/download, and audible sound output across devices. The destructive “clear all data” control was not triggered. Android hardware-back behavior and a full-length real-time rest session were not exercised in this browser pass.


## v2.3 checks (2026-12-15)

- `node --check js/app.js` passed.
- CDP device emulation at 390 × 844 with `noanim=1&hour=16&name=小杉&age=mid&nogate=1`: no console errors or exceptions.
- Rest screen: speaker button is absolutely positioned in the top-right of the teal card; alternative tiles show exactly one selected state; title and play state follow the selection.
- Breath screen: island pet is positioned at the top-right; the phase text is announced via `aria-live`.
- Clues screen: the shortened heading no longer overlaps the pet; all 11 pet screens keep the heading on one line; the "再帮我一下" hints open and close, and `resetClues()` clears them.
- Home illustration loads from `assets/home-island-path.webp` (44 KB instead of 2 MB).
- Privacy page: export/import/clear entries and the add-to-home-screen note are present.
- `npm run build` copies the required files (including the WebP illustration) and writes `2.3.0` into `dist/index.html`.

**Not fully verified in this pass:** step timer completion under headless background throttling (use a visible tab or accelerated demo), full-length real-time rest, audible output on a physical device, Android hardware back, and a release APK rebuild for versionCode 9.


## v2.4 checks (2026-12-16)

- `node --check js/app.js` passed; `npm run build` produced dist (12 files, 377 KB) with `?v=2.4.0` and SW cache `qgi-v21`.
- CDP smoke over local HTTP (dist): all 14 screens load with version `2.4.0`, tag `儿童版`, no console errors/exceptions.
- Service Worker: registered scope `/`, cache `qgi-v21` populated; offline reload serves cached `index.html` and renders Home (`2.4.0`).
- Timer regression (`?fast=1`) against dist: breath ends → 「呼吸完了」; move ends → done; step reaches `2:00` → done; rest early finish → `restclose`; leaving rest and returning restores `2.62%` with 「继续休息」.
- Android release APK: versionCode 11 / versionName 2.4.0, V2 signed (certificate SHA-256 `fa9a9b5b…`), assets contain `?v=2.4.0` and `qgi-v21`; DEX contains `com.conyoung.island.NativeTts` and `MainActivity`; APK manifest contains `android.intent.action.TTS_SERVICE` query.

**Not fully verified in this pass:** audible TTS output and hardware-back behavior on a physical Android device (no device connected).


## v2.5 checks (2026-12-16)

- `node --check js/app.js` passed; `npm run build` produced dist (12 files, 396 KB) with `?v=2.5.0` and SW cache `qgi-v22`.
- CDP smoke over dist: 16 screens (new `fish`, `find`), rail walk through every screen with no console errors/exceptions.
- Fish: rest tile opens the fish screen; color + part taps paint parts and persist to localStorage (`progress.fish`); note and chosen color update; back to rest keeps `涂一只慢慢鱼` selected;「涂到这里，收个尾」→ 收尾盒.
- Find: wrong-shape tap shows「再找找看，它不太像圆形」and shakes; correct taps fill green, light dots (1–5), button text follows count, 5/5 →「5 个都找到了，收个尾」→ 收尾盒; progress persists (`progress.find`).
- Growth: typing a moment and pressing 记下来 adds it to `ownMoments`, shows in the list with toast, and survives reload; empty input shows a gentle toast.
- Parent: 「可以这样说」card renders the three scenario scripts; age tier switching teen ↔ mid updates `#tileFish` label/attr correctly via stable `#tileFish` selector; `body.tier-teen` toggles.
- Android release APK: versionCode 12 / versionName 2.5.0, V2 signed (certificate SHA-256 `fa9a9b5b…`), assets contain `?v=2.5.0`, `qgi-v22`, `scr-fish`/`scr-find`/`momentInput`/`say-card`.

**Not fully verified in this pass:** audible output and real-device interaction for the new activities; import of an exported file containing `ownMoments` was validated by code path only.
