# HANDOFF

Updated on 2026-12-30 (17:30, Brasilia time) for a fresh session, after the AI expansion. Code state: `68ef80f` on `main` (a later commit only touches this file). Everything is pushed and deployed. Read `AGENTS.md` (rules, file map) and `README.md` (features, architecture, limits) next; this file does not repeat them in full.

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
Delivered: Studio Mode, then the AI expansion (transcript and captions, audio to MIDI, text to speech, echo removal, voice highs) and the removal of Liquid Glass. 

**Next task under discussion: saving projects in each person's own Google Drive.** The user wants accounts that at least save projects, free for everyone, "even if they use their own Google accounts". Google Drive was recommended and explained, and the user was asked whether to start the code and the privacy page while they create the Client ID. **They have not answered yet. No code was written.**

Expected outcome: a person signs in with Google (optional), saves a project to their Drive and opens it on another device. No server, no cost for the user, no audio stored by the site.

### User requirements and constraints
Workflow:
- **Always commit, straight to `main`, and push. Never open a pull request.**
- Reply in Portuguese (Brazil), short and direct. Admit errors plainly.

Product:
- Simple Mode stays an improved version of the editor the user already had. **Do not change its layout radically.** Structural changes belong in Studio Mode only.
- **No Liquid Glass and no other glass or live blur, anywhere.** Solid surfaces, thin edges, discreet shadows.
- Keep the visual identity: palette, lava-lamp background, preset colours, typography, logo, light and dark themes. No generic template look.
- The landing page always shows the full look, never Performance Mode.
- Performance Mode uses solid colours and never lowers export quality.
- Studio Mode on a phone shows a warning but is not blocked.
- English and Portuguese (Brazil). The browser language is picked automatically; flags of the UK and Brazil in the selector.
- Any environment combines with any look, and switching never destroys a project.
- Every slider moves finer while Shift is held.

Integrity:
- No fake buttons, models, metrics or test results. No performance promises that were not measured.
- Only real published AI models, run locally, with a warning before heavy ones. Audio never leaves the device.
- Do not remove features without a technical reason. No unexpected normalisation.
- No backend: must keep working on GitHub Pages. The user dropped the idea of a paid SaaS version.
- Accounts, if built, must cost nothing. Recommended, not yet confirmed by the user: signing in stays optional and everything keeps working locally without it.
- Audio to MIDI only exports a `.mid`. Virtual instruments, MIDI tracks and a piano roll are out of scope.
- No AI model downloads without the person asking. Nothing under GPL is bundled.

## 2. CURRENT STATE

### Completed
- Studio Mode: timeline, clip editing, mixer, effects on clip/track/bus/master, automation, analysis, recording, freeze, projects (`.aepj`), AI splitting to tracks, multitrack export.
- Simple Mode: phone toolbar at the bottom, less drawing while the player is off screen.
- First visit setup, AI model manager, Diagnostics, offline use, landing page with both environments, translations.
- AI windows in both modes: Whisper, Basic Pitch, Kokoro, WPE and BS-RoFormer dereverb, FLowHigh (`README.md`, AI models).
- Follow-up fixes listed in section 4.

### In progress
Nothing in the code. The working tree is clean and equal to `origin/main`. The Google Drive proposal waits for the user's answer.

### Unfinished
- Google Drive projects: not started (section 6).
- Confirmation on real devices (below).
- AI on several processor threads: browsers only allow it on cross-origin isolated pages. `sw.js` could add the headers (COOP `same-origin`, COEP `credentialless`). Not started; needs care with the CDN libraries. **Conflict (assumption, from Google's documentation):** COOP `same-origin` breaks the Google sign-in popup, so do not do both without testing.

### Known bugs and unresolved issues
No confirmed open bug. Open questions:

| Item | Status |
| --- | --- |
| Background colours cut at the end of the page on phones | Fix is live. The cut was **never reproduced** in the emulator. The cause (address bar hiding) is an assumption. Waiting for the user. |
| Real phone (touch, recording, low memory) | Not tested, only emulated |
| Firefox | Not tested |
| Safari | Only WebKitGTK on Linux was tested, not Safari on iPhone or Mac |
| Mel-Band RoFormer with real weights on a graphics card | Not tested, only a small stand-in model |
| WebGPU path of Whisper Small, FLowHigh and BS-RoFormer Dereverb | Only the processor path was run |
| How the voice highs and the echo removal sound | Levels, spectrum and transcripts were checked; nobody has listened yet |
| Default recording latency with a real microphone | Not tested, only Chrome's fake device |

Accepted limits:
- Browsers may erase saved projects; the `.aepj` file is the safe copy. **Only Studio Mode has `.aepj`.** Simple Mode keeps one autosaved project in IndexedDB and has no project file. The user was told anyone can already download an `.aepj`; that is true in the studio only.
- If the browser runs out of storage, a model runs but is not kept, and the text still says it downloads "the first time" (seen with Whisper Small on the live site).
- The time left shown by FLowHigh was too low on a computer without a graphics card. It was adjusted, and not measured again.
- For a moment after a pitch change, the studio plays a fast, lower-quality shift until the fine version is ready.
- A preset that uses the compressor can differ by up to about 3 dB in the lows between the two modes.
- Shift does not cover EQ graph points or automation points.
- A bus feeds the master only, not other buses. No MIDI tracks, no VST.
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
| `device.js` | Device tier and Performance Mode |
| `settings.js`, `tour.js` | Settings, model manager, Diagnostics; first visit and tutorial |
| `fine-drag.js` | Shift fine drag for every `input[type=range]` |
| `project-store.js` | Simple Mode autosave |
| `loader.js` | On-demand libraries, `STUDIO_VERSION`, `INSIDE` version list |
| `sw.js`, `offline.js` | Offline use |
| `i18n.js`, `locales/pt-BR.js`, `locales/pt-BR.studio.js`, `locales/pt-BR.lab.js` | Languages; English text is the key |

### AI
| Path | Purpose |
| --- | --- |
| `ai-models.js` | Catalogue: files pinned to a revision with SHA-256, needs, recommendation rules |
| `ai-worker.js` | Downloads, checks, caches and runs models (WebGPU or WebAssembly) |
| `ai-dsp.js` | Transforms around the models |
| `ai-tools.js` | AI panel, part mixer, model manager, and `lab` (running a model for the windows) |
| `ai-lab.js`, `ai-lab.css` | The windows of the new tools, loaded on first use |
| `ai-transcript.js` | Words, corrections, cuts, captions, TXT/SRT/VTT |
| `ai-whisper.js`, `ai-midi.js`, `ai-speech.js`, `ai-highs.js` | Mathematics around each model |
| `resample-worker.js` | Sample-rate change for the AI |
| `studio/lab.js`, `createLabStage()` in `script.js` | What the windows may do to each environment |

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

### For the Google Drive task
| Path | What is there |
| --- | --- |
| `studio/store.js` | `pack(project, getBlob, onProgress)` makes the `.aepj`; `unpack(file)` reads it; `listProjects`, `saveProject` |
| `studio/studio.js` | `saveFile()`, `openFile(file)`, `saveNow()`, `projectMenu(item)`, `loadRecent()`, the command list |
| `script.js` | `projectRecord()`, `saveNow()`, `restoreSettings(saved)`, `offerRestore()`, `studioHost` |
| `project-store.js` | Simple Mode storage: original file, settings, edited audio in pieces |
| `sw.js` | Only handles GET of the site and pinned libraries, so Google's calls pass through |

Texts that promise the audio never leaves the device, to review for people who turn Drive on: `index.html` (description), `painel/index.html` (`.upload-hint`), `studio/studio.js` (empty timeline), `locales/`. The ones about the AI stay true.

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
| `d011b50` | Liquid Glass removed; solid controls, lighter background |
| `a747fa5` to `872d160` | Whisper, Basic Pitch, Kokoro, echo removal, FLowHigh, and their windows in both modes |
| `9c29386` | Finer sample-rate change around the AI models |
| `fc79cfa` | FLowHigh opens in the browser: its one 64-bit constant is rewritten |
| `283a9b8` | AI errors say "memory" only when it is memory; the real reason goes to Diagnostics |
| `fc3658e` | Whole words in the odometer, so they get translated |
| `3bf24bb` | Downloads retry a connection that goes quiet; missing translations in the model windows |

### Why
- **Pitch:** a live shifter answers at once (`assets.nearly`). The fine version is worked out 220 ms after the control rests, and only the latest value is processed (`engine.tune`, `assets.tune`).
- **Project name:** Enter saves it, and it can also be edited in the Inspector with the Master selected.
- **Effects row:** it has a horizontal scrollbar and each card scrolls itself. The wheel scrolls the card under the pointer first, then the row. This is intended.
- **Glass:** the live blur kept a computer without a graphics card at 11 to 20 fps. Measured before and after, all Chrome processes: Simple playing 115% to 61% CPU and 11 to 60 fps; Studio playing 109% to 65% and 10 to 60 fps. Performance Mode is about the same as before (27% to 22%, 22% to 23%).
- **Word times:** they come from Whisper's cross attention (`align` in `ai-whisper.js`), so only `_timestamped` exports work.
- **Kokoro without espeak-ng:** espeak-ng is GPL-3.0, so `ai-speech.js` has its own Portuguese rules (94% equal to espeak-ng in 30,000 words) and the CMU dictionary for English.
- **WPE first:** the good dereverb networks found are GPL-3.0 or OpenRAIL. WPE is a formula under MIT and is the default.
- **Google Drive over Supabase and Firebase:** projects carry their audio and easily pass 100 MB. In Drive each person uses their own space, so there is no bill, no server and no audio of other people to protect. Supabase was suggested only if the user later wants sharing or payments.
- **Shift drag:** `fine-drag.js` corrects the value in the capture phase, so no slider needs its own code.
- **Phone background:** `.ambient` and `.lava` are 130lvh tall, starting at -15lvh.

### Tests and results
Run while updating this file, on the current code:
- `npm test`: 141 passed, 0 failed. `npm run check`: passed.

Run earlier the same day, while the AI tools were built:
- Headless Chrome, local copy, both modes, English and Portuguese, light and dark, phone width: every AI window opened, ran, was used and undone. No page errors.
- Real weights: Whisper Base and Kokoro in Portuguese (the speech was transcribed word for word), Basic Pitch (a scale came back with its 8 notes), WPE. FLowHigh in the browser with its real voice network and random weights in the other one; its input picture equals the reference code (difference 5e-7).
- MP4 with captions exported and looked at. `.mid` read back with another program.
- Live site in a cloud browser without a graphics card (2 threads), official files from Hugging Face: Kokoro; Whisper Base and Small, both word for word in Portuguese; FLowHigh (about a minute for 7 s of speech); BS-RoFormer Dereverb (under 2 minutes for 7 s, and Whisper still understood every word after it).
- Editing, export, precision (playback against export, difference 0), AI splitting (parts add up, difference 0), offline: passed.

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
| `OfflineAudioContext` to change the sample rate | It joins samples with straight lines: dull highs, and mirror sounds that fooled the models | `resample` in `ai-tools.js` |
| Saying "not enough memory" for every AI error | It hid that FLowHigh could not open at all | `broken()` in `ai-worker.js`; the browser's words are in Settings, Diagnostics |
| Trusting a stand-in model with the same shape | It has none of the real operators, so it opened and the real one did not | Export the real graph, or test on the live site |
| `audiojs/restore` for echo and highs | Its licence puts conditions on the results | WPE and FLowHigh |
| `aria-label` in CSS selectors | Broke in Portuguese, because labels are translated | Classes or data attributes |
| First `<button>` of a dialog form as Cancel | Enter pressed Cancel and lost the new name | The confirm button must be the form's default |
| Reproducing the cut background in phone emulation | Never appeared; the emulator has no moving address bar | A real phone |
| Reaching the live site or AI model hosts from the sandbox shell | Refused by the network proxy (HTTP 403) | A browser tool for the live site; stand-in models for tests |

## 6. NEXT STEPS

### Resume here
Ask, or read in the new message, whether the user wants the Google Drive feature and has the **OAuth Client ID** (ends in `.apps.googleusercontent.com`; it is public and may go in the code). Never ask for, accept or commit a client secret. If the user brings another request, that comes first.

Steps already given to the user: project "Audio Editor" at console.cloud.google.com; enable the Google Drive API; consent screen External with the scope `drive.file`, published to production; credential "OAuth client ID", type Web application, origin `https://delislt.github.io`. Google also asks for a privacy policy link, which we would write as a page of the site.

### Remaining tasks, in order
1. **Google Drive projects**, if the user says yes. Recommended strategy (assumptions to check against Google's current documentation before coding):
   - Google Identity Services token flow in the browser, scope `drive.file` only (the app sees only files it created). Load Google's script only when the person opens the feature. Keep the token in memory; it lasts about an hour, so handle asking again.
   - Start with Studio Mode, reusing `Store.pack` and `unpack`. Upload in resumable pieces with progress and cancel. Keep the Drive file id with the project, so saving again updates the same file.
   - A "My projects" list: open, rename, delete. Never overwrite silently when the Drive copy is newer.
   - Then decide with the user about Simple Mode, which has no project file yet.
   - A new module loaded on demand, a privacy page in both languages, the texts listed in section 3, translations and tests with a fake Drive server.
   - A real sign-in only works with the Client ID on an allowed origin. For local tests the user must add `http://localhost:4173` too.
2. **Graphics card.** Whisper Small, FLowHigh, BS-RoFormer Dereverb and Mel-Band RoFormer on the user's PC (RX 6600, 16 GB of RAM). If one fails, ask for the report in Settings, Diagnostics.
3. **Listening.** Ask how the echo removal and the voice highs sound.
4. **Phone background.** Ask whether it still cuts at the end of the page. If so, get the phone model, browser and a screenshot.
5. **Firefox and a real phone:** import, play, record, transcribe, export MP3, reopen the project.
6. **Optional:** several threads for the AI (section 2, Unfinished); Shift for EQ graph and automation points.

### Validating and publishing any change
1. Run the site: `python3 -m http.server 4173`, then open `/` and `/painel/`.
2. Raise the `?v=` of each changed file **everywhere it is requested**:
   - Files in `studio/`: `STUDIO_VERSION` in `loader.js`, and `dsp.js` inside `studio/dsp-worker.js`.
   - The AI windows (`ai-lab.js`, `ai-lab.css`, `ai-transcript.js`, `ai-midi.js`): `LAB_VERSION` in `loader.js`. The two extra locale packs share one version in `i18n.js`.
   - Workers, worklets and locales: also the `INSIDE` list in `loader.js`, plus the file that loads them.
   - A test fails if one file is requested with two versions, but not if you forget to raise it.
3. New interface text: English in the code and its translation in `locales/`, in the same change. No accented characters in `painel/index.html`.
4. New JavaScript file: add it to the `check` script in `package.json`.
5. Run `npm test` and `npm run check`.
6. Try it in a browser, in both modes. For audio changes, compare playback with the exported file. For interface changes, check phone width, both themes, both languages and Performance Mode.
7. Update `README.md` and `AGENTS.md` if behaviour or structure changed.
8. Commit to `main`, push, wait for the GitHub Pages deploy and check the live site.

The browser test scripts used in this session were scratch files outside the repository and are probably gone in a new session. The Node tests in `tests/` are the only automated tests that stay. For browser checks, drive headless Chrome with `puppeteer-core`; `window.AudioEditorStudio.current` gives access to the open studio.
