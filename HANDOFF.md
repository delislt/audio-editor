# HANDOFF

Written on 2026-12-30 for a fresh session. Code state: commit `08c0c08` on `main` (later commits only touch this file). Everything is pushed and deployed. Read `AGENTS.md` (rules, file map) and `README.md` (features, architecture, limits) next; this file does not repeat them in full.

Labels used here: **Verified** = run and observed. **Assumption** = reasoned, not observed.

## 1. PROJECT OBJECTIVE

### Main goal
A professional audio editor that runs entirely in the browser, hosted as a static site.

- Repo: `delislt/audio-editor`
- Landing page: https://delislt.github.io/audio-editor/
- Editor: https://delislt.github.io/audio-editor/painel/

Two environments:
- **Simple Mode:** one song at a time, light, the default suggestion for phones and weak computers.
- **Studio Mode:** multitrack editor (timeline, mixer, effects, automation, projects), aimed at computers.

### Current task
The "major rework" that created Studio Mode is delivered, and so are the fixes the user asked for afterwards. **No implementation task is open.** The expected outcome now is confirming the items in section 2 on real devices, then whatever the user chooses in section 6.

### User requirements and constraints
Workflow:
- **Always commit, straight to `main`, and push. Never open a pull request.**
- Reply in Portuguese (Brazil), short and direct. Admit errors plainly.

Product:
- Simple Mode stays an improved version of the editor the user already had. **Do not change its layout radically.** Structural changes belong in Studio Mode only.
- Keep the visual identity: Liquid Glass, palette, lava-lamp background, preset colours, typography, logo, light and dark themes. No generic template look.
- The landing page always shows the full look, never Performance Mode.
- Performance Mode uses **solid colours, no Liquid Glass**, and never lowers export quality.
- Studio Mode on a phone shows a warning but is not blocked.
- English and Portuguese (Brazil). The browser language is picked automatically; flags of the UK and Brazil in the selector.
- Any environment combines with any look, and switching never destroys a project.
- Every slider moves finer while Shift is held.

Integrity:
- No fake buttons, models, metrics or test results. No performance promises that were not measured.
- Only real published AI models, run locally, with a warning before heavy ones. Audio never leaves the device.
- Do not remove features without a technical reason. No unexpected normalisation.
- No backend: must keep working on GitHub Pages. The user dropped the idea of a paid SaaS version.
- Virtual instruments, piano roll and MIDI are out of scope until the core is stable.

## 2. CURRENT STATE

### Completed
- Studio Mode: timeline, clip editing, mixer, effects on clip/track/bus/master, automation, analysis, recording, freeze, projects (`.aepj`), AI splitting to tracks, multitrack export.
- Simple Mode: phone toolbar at the bottom, less drawing while the player is off screen.
- First visit setup, AI model manager, Diagnostics, offline use, landing page with both environments, translations.
- Follow-up fixes listed in section 4.

### In progress
Nothing. The working tree has no half-finished code.

### Unfinished
- Confirmation on real devices (below).
- More AI features: only suggested to the user, **not approved and not started**.

### Known bugs and unresolved issues
No confirmed open bug. Open questions:

| Item | Status |
| --- | --- |
| Background colours cut at the end of the page on phones | Fix is live. The cut was **never reproduced** in the emulator. The cause (address bar hiding) is an assumption. Waiting for the user. |
| Real phone (touch, recording, low memory) | Not tested, only emulated |
| Firefox | Not tested |
| Safari | Only WebKitGTK on Linux was tested, not Safari on iPhone or Mac |
| Mel-Band RoFormer with real weights on a graphics card | Not tested, only a small stand-in model |
| Default recording latency with a real microphone | Not tested, only Chrome's fake device |

Accepted limits:
- Browsers may erase saved projects; the `.aepj` file is the safe copy.
- For a moment after a pitch change, the studio plays a fast, lower-quality shift until the fine version is ready.
- A preset that uses the compressor can differ by up to about 3 dB in the lows between the two modes.
- Shift does not cover EQ graph points or automation points.
- A bus feeds the master only, not other buses. No MIDI, no VST.
- Storage uses IndexedDB only, not OPFS.

## 3. RELEVANT FILES

All paths are relative to the repository root.

### Site and Simple Mode
| Path | Purpose |
| --- | --- |
| `index.html`, `landing.css`, `landing.js`, `demo/` | Landing page |
| `painel/index.html` | Editor markup and script order (asset paths start with `../`) |
| `script.js` | Simple Mode; switches environments; exposes `studioHost` |
| `audio-editor-core.js` | Pure editing, selection, history, tempo and key logic |
| `audio-engine.js` | Tone.js live graph |
| `export-engine.js`, `encode-worker.js` | Rendering and encoding, shared by both modes |
| `limiter-worklet.js` | "Clean bass" limiter |
| `styles.css` | Editor styling, including `.ambient` and `html.perf-lite` |
| `device.js` | Device tier and Performance Mode; removes the glass library's layers |
| `settings.js`, `tour.js` | Settings, model manager, Diagnostics; first visit and tutorial |
| `fine-drag.js` | Shift fine drag for every `input[type=range]` |
| `project-store.js` | Simple Mode autosave |
| `loader.js` | On-demand libraries, `STUDIO_VERSION`, `INSIDE` version list |
| `sw.js`, `offline.js` | Offline use |
| `i18n.js`, `locales/pt-BR.js`, `locales/pt-BR.studio.js` | Languages; English text is the key |

### AI
| Path | Purpose |
| --- | --- |
| `ai-models.js` | Catalogue: files pinned to a revision with SHA-256, needs, recommendation rules |
| `ai-worker.js` | Downloads, checks, caches and runs models (WebGPU or WebAssembly) |
| `ai-dsp.js` | Transforms around the models |
| `ai-tools.js` | AI panel and part mixer |

### Studio Mode (`studio/`)
| Path | Purpose |
| --- | --- |
| `model.js` | Project data and every edit. Pure, runs in Node |
| `dsp.js`, `dsp-worker.js` | Pitch, stretch, resampling, analysis in a worker |
| `fx.js` | Effects, controls, latency and tail (`EFFECTS`, `delayOf`) |
| `worklets.js` | Meters, recorder, compressor, gate, de-esser, pitch shift |
| `engine.js` | `Mix` graph, live engine, offline `render` |
| `assets.js` | Decoded audio and processed versions (`nearly`, `tune`, `prepare`) |
| `store.js`, `zip.js` | IndexedDB projects and `.aepj` |
| `timeline.js`, `panels.js`, `ui.js`, `icons.js`, `studio.css` | Interface |
| `export.js`, `studio.js` | Export dialog; the app and its commands |

### Other
- `tests/`: Node tests. `tests/static-integration.test.js`, `offline.test.js` and `i18n.test.js` catch missing versions, ids and translations.
- `vendor/`: third-party files. **Do not edit.**

### Architecture decisions
- Plain HTML, CSS and JavaScript. No build and no npm dependencies. Runtime libraries are pinned (table in `README.md`).
- Simple Mode must never load `studio/`. Only `AudioEditorLoader.needStudio()` does.
- Studio time is whole frames at 48 kHz. Clips point to files and never copy or change audio.
- Change projects only through `app.edit(label, change)`, so undo, saving and playback follow.
- One `Mix` graph serves playback and export. Effects declare latency, and the other paths wait for them.
- `sw.js` keeps `?v=` files for good, so **a changed file without a new `?v=` never reaches returning visitors**.
- `/painel/` stays as the address because links and saved shortcuts use it.

## 4. CHANGES MADE

### Implemented
| Commit | Change |
| --- | --- |
| `757a15f` | Studio engine: project model, playback, export, effects, storage |
| `d3b783c` | Studio Mode interface; environment choice on the first visit |
| `eb006d0` | Landing page, phone layout, offline use, exact cuts, docs |
| `35a8b2a` | Control names for screen readers, thin scrollbars |
| `1442c76` | Studio: pitch, effects row scrolling, renaming, empty timeline |
| `503ea63` | Performance Mode with solid colours |
| `08c0c08` | Shift fine drag; background reaches past the screen on phones |

### Why
- **Pitch:** a live shifter answers at once (`assets.nearly`). The fine version is worked out 220 ms after the control rests, and only the latest value is processed (`engine.tune`, `assets.tune`).
- **Project name:** Enter saves it, and it can also be edited in the Inspector with the Master selected.
- **Effects row:** it has a horizontal scrollbar and each card scrolls itself. The wheel scrolls the card under the pointer first, then the row. This is intended.
- **Performance Mode:** the glass library drew its own layers over the CSS, so `device.js` destroys its instances.
- **Shift drag:** `fine-drag.js` corrects the value in the capture phase, so no slider needs its own code.
- **Phone background:** `.ambient` and `.lava` are 130lvh tall, starting at -15lvh.

### Tests and results
Run while writing this file, on the current code:
- `npm test`: 127 passed, 0 failed. `npm run check`: passed.
- Headless Chrome, local copy: editing suite passed; live playback against export, difference 0; every studio effect answered to its controls; pitch and renaming worked; Shift drag worked on horizontal and vertical sliders; Performance Mode left 0 glass layers in both modes; the studio opened and exported a WAV offline. No page errors.

Run earlier in the same session, not repeated:
- Every export format including MP4 and the ZIP of tracks; `.aepj` save and open; project restored after a reload.
- Split parts add up to the original exactly (difference 0), with a stand-in model.
- WebKitGTK: opened, played and exported.
- Live site in a cloud browser: the studio opened, the demo played, the project came back after a reload.
- Performance against the version before the rework: Simple Mode has the same CPU use while playing, 2 to 3% more memory, and 4.5% CPU instead of 12% with the player off screen. Studio with 12 tracks and 28 effects used 13 to 15% CPU, and rendering 60 s took 20 to 25 s. These figures are from the cloud test machine, not a user's computer.

## 5. FAILED ATTEMPTS

Do not repeat these without new evidence.

| Approach | What happened | Use instead |
| --- | --- | --- |
| Processing a full pitched version for every slider step | Steps queued up and the clip went silent; the user saw pitch as broken | Live shifter, then only the latest value |
| Ending a clip's source exactly at its last frame | One extra sample played at cuts | Source duration half a sample short |
| `DelayNode` with automatic channel count | The delay lost its tail when the input changed between mono and stereo | `FX.delayOf`, always stereo |
| Hiding the glass in Performance Mode with CSS only | The library's `.lg-layers` stayed on top | `LiquidGlass.destroy` in `device.js` |
| `aria-label` in CSS selectors | Broke in Portuguese, because labels are translated | Classes or data attributes |
| First `<button>` of a dialog form as Cancel | Enter pressed Cancel and lost the new name | The confirm button must be the form's default |
| Reproducing the cut background in phone emulation | Never appeared; the emulator has no moving address bar | A real phone |
| Reaching the live site or AI model hosts from the sandbox shell | Refused by the network proxy (HTTP 403) | A browser tool for the live site; stand-in models for tests |

## 6. NEXT STEPS

### Resume here
There is no code to finish. Start by asking the user whether the background still cuts at the end of the page on their phone. If a new request arrives first, do that instead.

### Remaining tasks, in order
1. **Phone background.** If it still cuts, get the phone model, browser and a screenshot. Check `.ambient` in `styles.css` and `.lava` in `landing.css`, and also whether the `html` and `body` background shows during overscroll.
2. **Mel-Band RoFormer on the user's PC** (RX 6600, 16 GB of RAM). Settings, manage models, download it, split a short song. If it fails, ask for the report in Settings, Diagnostics.
3. **Firefox and a real phone:** import, play, change pitch, record, export MP3, reopen the project.
4. **Next AI feature, only if the user approves.** Whisper was recommended (transcription, captions in the MP4, cutting by text). The user has not answered.
   - Pick a published ONNX model with word timing. Check its licence and pin the revision and SHA-256 in `ai-models.js`.
   - Run it in `ai-worker.js`, WebGPU first and WebAssembly as the fallback.
   - Build in this order: transcript with clickable words, cutting by text through `app.edit`, captions in the video export.
   - Later ideas: Basic Pitch (`.mid` export), Kokoro (speech), FLowHigh (voice highs). Dereverb is GPL-3.0, so its licence must be settled first.
5. **Optional:** Shift for EQ graph points (`studio/panels.js`) and automation points (`studio/timeline.js`).

### Validating and publishing any change
1. Run the site: `python3 -m http.server 4173`, then open `/` and `/painel/`.
2. Raise the `?v=` of each changed file **everywhere it is requested**:
   - Files in `studio/`: `STUDIO_VERSION` in `loader.js`, and `dsp.js` inside `studio/dsp-worker.js`.
   - Workers, worklets and locales: also the `INSIDE` list in `loader.js`, plus the file that loads them.
   - A test fails if one file is requested with two versions, but not if you forget to raise it.
3. New interface text: English in the code and its translation in `locales/`, in the same change. No accented characters in `painel/index.html`.
4. New JavaScript file: add it to the `check` script in `package.json`.
5. Run `npm test` and `npm run check`.
6. Try it in a browser, in both modes. For audio changes, compare playback with the exported file. For interface changes, check phone width, both themes, both languages and Performance Mode.
7. Update `README.md` and `AGENTS.md` if behaviour or structure changed.
8. Commit to `main`, push, wait for the GitHub Pages deploy and check the live site.

The browser test scripts used in this session were scratch files outside the repository and are probably gone in a new session. The Node tests in `tests/` are the only automated tests that stay. For browser checks, drive headless Chrome with `puppeteer-core`; `window.AudioEditorStudio.current` gives access to the open studio.
