# AGENTS.md

## Scope

These instructions apply to the entire repository. They are for every contributor, person or AI agent.

This is the only working document of the repository besides `README.md`. **Update it in every commit**, so it always describes the code as it is: files and what they do, rules, versions, known gaps and approaches that failed. Never commit `HANDOFF.md`, session notes or personal to-do lists.

## Project snapshot

Audio Editor is a static, local-first browser application. There is no backend, compilation step, package installation step, or checked-in CI workflow. GitHub Pages serves the repository files directly.

The app uses plain HTML, CSS, and JavaScript. Runtime audio processing stays in the browser. Node is used only for the built-in test runner and syntax checks.

## Repository map

- `index.html`, `landing.css`, `landing.js`, `demo/`: landing page. The demo clips are eight bars of "Okie Dokie" by Scandinavianz (credited in the footer; keep the credit) rendered through the export graph with factory presets. The page says the editor is free, open source, local and has AI: only list AI tools that exist. The creator's credit (Instagram and GitHub profile logos) and the repository (GitHub logo after a word, so the two are not confused) stay here, at the end of the dashboard and in Settings, as links with `class="social"` and a label for screen readers. The logos are unmodified files in `vendor/simple-icons-16.42.0`, used as CSS masks.
- `ai-tools.js`: AI panel (song splitting, voice noise removal), part mixer and its pure helpers. It only touches the editor through the host object made by `createAiTools()` in `script.js`.
- `ai-models.js`: every AI model offered, with its files, needs, limits and the rules for recommending or warning. Only real published models that were run in the editor belong here. Files are pinned to a revision with their SHA-256.
- Voice separation (`voices` in `ai-models.js`) gives the parts `lead` and `backing`. A model with `from: 'vocals'` needs the vocals of a split first: `team()` in `ai-tools.js` adds the splitting model, and an existing split is reused with its mix. The lead is always the vocals minus the backing, so the parts add up to the song.
- `ai-worker.js`: downloads, checks, caches (Cache API) and runs the models off the page, with WebGPU or WebAssembly. ONNX Runtime Web is pinned on jsDelivr. Never send audio over the network.
- `ai-dsp.js`: transforms, section joining and sample-rate change around the models, tested in Node. `resample-worker.js` runs the last one: never resample through an `OfflineAudioContext`, it dulls the highs.
- `media-import.js`: the sound of a video (MP4, MOV, MKV, WebM, TS), loaded by `AudioEditorLoader.needVideo()` with Mediabunny when a video is imported. It copies the compressed audio into an audio file without encoding it again, asks which track when there are several, and only decodes to WAV what the browser cannot open that way. `skipStart` writes an edit list so AAC does not start late.
- `ai-text.js`: the "Edit by text" window. What happens to the words happens to the audio, through the `stage` (`cut`, `copy`, `paste`, `retype`, `undo`). The rules for words and times (`removeTimes`, `lift`, `place`, `insertTime`, `search`, `fillers`, `repeats`, `pauses`) are in `ai-transcript.js`.
- `ai-lab.js`, `ai-lab.css`: the windows for audio to MIDI, text to speech, echo and highs, and what `ai-text.js` shares with them (`kit`, the caption panel), used by both environments and loaded by `AudioEditorLoader.needLab()` when one opens. They never touch audio themselves: each environment gives a `stage` (`createLabStage()` in `script.js`, `studio/lab.js`), and the models run through `aiTools.lab`.
- `ai-transcript.js`: words `{ t, a, b, n }` (text, start, end, new line), corrections, cuts, captions and subtitle files. Simple Mode keeps them in `workingData.transcript`; an edit in `performEdit` must say what it `removed`, or that it `moved` things, so they follow. The studio keeps them in the asset, in the time of the file, so clips can move freely.
- `ai-whisper.js`, `ai-midi.js`, `ai-speech.js`, `ai-highs.js`: the mathematics around Whisper (log-mel, decoding, word times), Basic Pitch (notes, `.mid`), Kokoro (Portuguese and English to phonemes) and FLowHigh. No DOM; tested in Node by `tests/lab.test.js`. `ai-worker.js` loads each one only for its task.
- `vendor/basic-pitch-0.4.0`, `vendor/denoise-dereverb-0.6.1` (one bundled file), `vendor/demucs-web-1.0.2`, `vendor/rnnoise-wasm-2025.1.5`, `vendor/deepfilternet-web-0.1.0`: unmodified, do not edit.
- `device.js`: detects what the device can handle and owns Performance Mode (`html.perf-lite`), loaded in the editor's `<head>`. The landing page never uses it and always shows the full look. Memory budgets for undo, imports and AI come from here. Browsers understate hardware (memory stops at 8 GB, Brave invents numbers), so the graphics card name can raise the tier, `setPower` lets the person correct it, and `forceLite` is only for real crashes or lack of memory. AI recommendations follow the tier, not Performance Mode.
- `loader.js`: heavy libraries (lamejs, FLAC decoder, Mediabunny) load on first use through `AudioEditorLoader.need(name)`. Do not add them back as script tags.
- `google-drive.svg`: the Google Drive logo of 2026, from `@iconify-json/logos` 1.2.21 (CC0 collection; the mark is Google's). Every button that starts something in Google Drive shows it through the icon name `google-drive`. Google allows resizing it and nothing else: no recolouring, no redrawing.
- `icons.js`: only the Lucide 1.27.0 icons the editor uses. A new `data-lucide` name needs its paths added here; a test checks it.
- `encode-worker.js`: WAV/MP3 encoding, loudness matching, tempo and key detection away from the page.
- `zip.js`, `project-file.js`: the `.aepj` container for both environments, and the project file of Simple Mode (`simple.json`, the original file, and the edited audio as raw 32-bit floats only when it differs). The studio's file has a `project.json` instead and is made in `studio/store.js`. `kindOf` tells them apart.
- `drive.js`: projects and exported files in the Google Drive of the person, with the scope `drive.file` only, straight from the browser. The token lives in memory. Tested in Node with a fake Drive (`tests/drive.test.js`).
- `projects.js`, `projects.css`: the Projects window, Google's file chooser (`pick`) and sending exports (`send`), loaded by `AudioEditorLoader.needProjects()`, for both environments through the `stage` made by `openProjects()` in `script.js`. `localStorage` keeps which Drive file belongs to each project and its checksum, so a copy changed elsewhere is never replaced without asking. 
- `google/index.html`: where Google comes back after the person chooses files. `choose()` in `projects.js` opens Google's page in a window (OAuth address with `trigger_onepick=true`), this page sends only the file ids to the editor through a `BroadcastChannel`, and `drive.info` reads them with the access the editor already has. The `code` in the address is discarded: exchanging it needs the client secret. No API key. The address of this page must be in the client's authorized redirect URIs, and the Google Picker API must be enabled.
- The `google-site-verification` tag in `index.html` proves to Google who owns the site, for the Drive consent screen. Keep it, or the ownership is lost.
- `privacy/index.html`: privacy page, required by Google's consent screen. Update it when a new service is used or anything new is stored.
- `project-store.js`: IndexedDB autosave of the open project and the crash marker.
- `tour.js`: first visit. Asks for language, environment and look once, then, in Simple Mode, points balloons at the real controls (part one on entering, part two when a song is open). It also runs the balloons of the tutorials.
- `tour-modules.js`: the tutorials, one short module for each area, loaded by `AudioEditorLoader.needTour()` from Settings, the studio's View menu or the first visit to the studio. A step points at a real control; `before` opens what holds it, and a step whose control is not on the screen is skipped. When a control is added or moves, check its module.
- `i18n.js`, `locales/`, `flags/`: interface languages. English in the HTML and JavaScript is the source text and the key; `locales/pt-BR.js` maps it to Portuguese, with `{0}` for variable parts. `i18n.js` translates whatever reaches the page, so other files just write English. Every new text needs its translation; `tests/i18n.test.js` lists what is missing. Elements with names people typed carry `translate="no"`.
- `studio/`: Studio Mode, loaded only by `AudioEditorLoader.needStudio()`. `model.js` (project data and every edit, pure), `dsp.js`/`dsp-worker.js` (stretch, pitch, resampling, analysis), `fx.js` (effects and their controls), `tools.js` (windows of click removal, noise reduction, auto duck and generated sounds), `worklets.js`, `engine.js` (`Mix`, live engine, offline `render`), `assets.js` (decoded audio), `store.js` (IndexedDB and `.aepj`), `ui.js` (small DOM helpers), `timeline.js` (canvas), `panels.js`, `export.js`, `studio.js` (the app and its commands). It talks to the rest of the site only through `studioHost` in `script.js`.
- `locales/pt-BR.studio.js`, `locales/pt-BR.lab.js`, `locales/pt-BR.tour.js`: words only the studio, the AI windows or the tutorials use.
- Preset files (`.json`, `app: 'audio-editor-presets'`): made and read by `serializePresetFile`, `parsePresetFile` and `mergeNamed` in `audio-editor-core.js`; `exportPresets` and `importPresets` in `script.js` serve both environments and take the studio's effect chains along.
- `fine-drag.js`: Shift makes any range input move finer while dragged. It sets the value in the capture phase, before other listeners.
- `sw.js`, `offline.js`: offline use. Pages come from the network first; files with `?v=` are saved for good, so a changed file must always get a new version. A test checks that each file is asked for with a single version everywhere, including the lists in `loader.js`.
- `settings.js`: Settings, confirmation and diagnostics dialogs.
- `theme.js`: light/dark theme shared by both pages, loaded in `<head>` and saved in the browser.
- `painel/index.html`: editor markup (served at `/painel/`, so its asset paths start with `../`), third-party script tags, and runtime load order.
- `styles.css`: all application styling and responsive rules.
- `script.js`: Simple Mode: DOM coordination, editor state, waveform UI, presets, and user operations. Also switches environments.
- `audio-editor-core.js`: browser-independent editing, selection, history, filename, preset, and validation logic.
- `audio-engine.js`: the shared real-time Tone.js/Web Audio processing graph and audio-session startup.
- `motion.js`: interface transitions; helpers apply the final state first and only decorate it.
- `clean-render.js`: our own offline renderer, for browsers that add noise to theirs (Safari).
- `export-engine.js`: offline rendering and WAV/MP3/FLAC/M4A encoding. Audio reaches encoders in blocks; never make a second full copy of a song.
- `tests/`: Node tests for core logic, export helpers, DOM references, and static dependency order.
- `vendor/mediabunny-1.53.0/`: pinned third-party generated/minified files plus their MPL-2.0 license.
- `pitch-shifter-processor.js` and `pitch-worklet.js`: legacy worklet files; verify current references before changing or removing them.
- Image and favicon files: static site assets.

## Setup and run

No dependency installation is required. The repository does not contain a lockfile, and `package.json` declares scripts but no npm dependencies.

Requirements:

- Node.js with support for `node --test`. The repository does not pin a Node version.
- Python 3 only if using the documented local static server.

From the repository root:

    npm test
    npm run check
    python3 -m http.server 4173

Then open `http://localhost:4173/` (landing page) or `http://localhost:4173/painel/` (editor).

Do not open `index.html` only through a `file://` URL when validating changes; use an HTTP server so browser loading behavior matches GitHub Pages more closely.

## Raising file versions

`sw.js` keeps every `?v=` file for good, so a changed file without a new version never reaches people who already visited. Raise it everywhere the file is asked for:

- `studio/` files: `STUDIO_VERSION` in `loader.js`, and `dsp.js` inside `studio/dsp-worker.js`. `worklets.js` has its own version in `studio/engine.js` and `loader.js`: raise both when it changes, or old browsers lack the new processors.
- `ai-lab.js`, `ai-lab.css`, `ai-text.js`, `ai-transcript.js`, `ai-midi.js`: `LAB_VERSION` in `loader.js`.
- `project-file.js`, `drive.js`, `projects.js`, `projects.css`: `PROJECTS_VERSION` in `loader.js`; `zip.js`, `media-import.js` and `tour-modules.js`: `ZIP`, `VIDEO` and `TOUR` in the same file.
- `locales/pt-BR.studio.js`, `pt-BR.lab.js` and `pt-BR.tour.js` share one version, in `i18n.js` and `loader.js`.
- Workers, worklets and languages: the file that loads them and the `INSIDE` list in `loader.js`.
- Everything else: the pages in `index.html` and `painel/index.html`.

Tests fail when one file is asked for with two versions. They cannot tell when you forgot to raise it.

## Available verification

- `npm test`: runs `node --test tests/*.test.js`.
- `npm run check`: runs syntax checks for every JavaScript file of the site. Add new files to it.
- Browser smoke test: load an audio file, exercise the affected controls, confirm playback, and export at least one affected format.

There are currently no repository commands for build, lint, formatting, type checking, or end-to-end browser tests. Do not invent substitutes or report those checks as passing. There is also no checked-in GitHub Actions workflow; GitHub Pages configuration is external repository state.

## Architecture and invariants

- Keep `originalBuffer` immutable. Destructive edits replace `workingBuffer`; effects remain non-destructive.
- Simple Mode must not load anything from `studio/`, and neither environment loads `ai-lab.js` before one of its windows opens.
- Weights under GPL or with terms on the results are never bundled. A model with such a licence is only offered from its author's page, with the licence shown.
- In the studio, audio is never edited: clips point at files. Change projects only through `app.edit(label, change)`, so undo, saving and playback follow. Times are whole frames at 48 kHz.
- `Mix` serves playback and export. A new studio effect declares its latency and tail in `fx.js`; check that a track and its inverse still cancel out.
- Preserve the processing order documented in `README.md`.
- Keep monitor volume out of exported audio. Processing Gain is included in exports.
- Keep real-time playback and offline export on the shared processing graph. A new effect is incomplete until both paths behave consistently.
- Preserve the single shared audio-context/session startup path, especially for iOS user-gesture requirements.
- Keep pure, browser-independent behavior in `audio-editor-core.js` so it remains testable under Node.
- Exports never read audio back from the browser's own offline renderer in Safari (every browser on an iPhone). Its protection against fingerprinting multiplies each rendered sample by a random number, which is heard as a hiss that follows the bass. `clean-render.js` renders there instead: `needed()` decides, `Context` has the Web Audio nodes that the editor uses, with the browsers' formulas. Simple Mode builds its chain with `createPlainEffectGraph()` (keep it equal to `createToneEffectGraph()`); the studio uses the same `Mix` and `fx.js`. A new node or effect must work in `Context` too.
- Preserve the static dependency order in `painel/index.html`: codec libraries, core module, clean renderer, audio engine, export engine, `motion.js`, then `script.js`.
- Keep DOM `id` values unique and synchronized with `$()` references in `script.js`.
- Write user-facing copy in English (US) in the code and add its translation to every file in `locales/` in the same change. The editor is the "Dashboard" in English and "Painel" in Portuguese; the address stays `/painel/`.
- Solid surfaces by default: no glass effect and no live blur (`backdrop-filter`) in `styles.css`, the studio or the landing page. It held computers without a graphics card at 10 to 11 frames per second. A test checks it. Liquid Glass exists only as an option in Settings, off by default: `glass.js` downloads the unmodified library of `vendor/liquid-glass-2.0.0/` and `glass.css` when someone turns it on, Performance Mode keeps it off, and turning it off must leave nothing behind. The thumb of a slider or switch is plain CSS at rest and becomes a lens of Glass HQ's library while held (`hold()` in `glass.js`), over the real input, which keeps the value. `vendor/liquid-glass-0.1.3/liquid-glass.js` is that npm package bundled without React by the `build.mjs` beside it: rebuild it, never edit it.
- AI items shine (end of `styles.css`, `.shine` in `landing.css`): the names carry the preset's two colours and the buttons that start the AI glow. New AI items join those selectors. Nothing moves in Performance Mode or with Reduce Motion.
- Simple Mode keeps its layout. Structural interface changes belong in the studio.
- Performance Mode never lowers export quality.
- Models download only after the person asks.
- Preserve local-only processing: do not add uploads, telemetry, or backend calls without explicit product direction. The only uploads are the projects and exports the person sends to their own Google Drive.
- Google Drive is optional and nothing depends on it. Google's scripts load only when the person opens the Projects window, imports from Drive or saves an export there. `GOOGLE_CLIENT_ID` in `loader.js` is public and may be committed; a client secret never. While it is empty, every mention of Drive in the editor stays hidden.
- Maintain pointer, touch, keyboard, and narrow-screen behavior for UI changes.

## Brazilian Portuguese

The interface should read as if it had been written in Portuguese, by someone who works with audio. Never translate word by word; rewrite the sentence.

- In English, as Brazilian producers say them: pitch, gain, pan, fade, crossfade, mixer, delay, reverb, threshold, ratio, attack, release, knee, ceiling, make-up gain, drive, mix, limiter, high-pass, low-pass, shelf, bell, snap, ripple, loop, mute, solo, send, bus, master, timeline, stem, preset, bitrate, loudness, true peak, clipping (clipar), time stretch, a cappella.
- In Portuguese: faixa, clipe, forma de onda, taxa de amostragem, andamento, tom (key), graves, médios, agudos, abertura estéreo, compasso, marcador, automação, congelar, mixagem.
- Always the same word: dispositivo (not aparelho), Modo Simples, Modo Estúdio and Modo Desempenho with capitals, "Não foi possível..." for errors, "tente novamente", Recortar, Excluir, Restaurar. Only the first word of a title has a capital.
- An error says what happened and what to do. A test refuses the old words.

## Dependencies and generated files

- Do not hand-edit minified files under `vendor/mediabunny-1.53.0/`.
- Do not remove or alter `vendor/mediabunny-1.53.0/LICENSE`.
- Keep vendored Mediabunny files on the documented `1.53.0` version unless a dependency-upgrade task explicitly changes the version, files, license notes, and `index.html` references together.
- Treat favicon/PNG assets as generated binary assets; replace them only when the task explicitly requires it.
- External runtime libraries in `index.html` are version-pinned. Preserve their versions and integrity/cross-origin attributes unless deliberately upgrading them.
- Preserve the existing cache-busting query-string pattern on local CSS and JavaScript references; update the relevant value when a served asset change must invalidate browser caches.

## Code and test conventions

- Follow the existing plain JavaScript style: strict mode where present, two-space indentation, semicolons, single quotes in JavaScript, and descriptive camelCase names.
- Keep the UMD-style browser/CommonJS exports in core and engine modules so browser use and Node tests both continue to work.
- Prefer small pure helpers for buffer calculations and validation.
- Never mutate an input audio buffer unless the function contract explicitly requires it.
- Add or update tests in `tests/` for changed behavior, in the file that covers that part.
- For markup changes, verify accessible names, keyboard operation, status announcements, unique IDs, and the script-to-DOM reference test.

## Working rules

1. Inspect the relevant source, tests, and documentation before editing.
2. Keep changes scoped; do not change application behavior during documentation-only tasks.
3. Do not invent commands, supported formats, browser guarantees, or deployment conventions.
4. Avoid unrelated cleanup, especially in vendored, binary, or legacy worklet files.
5. Run the narrowest relevant checks while iterating, then run all available automated checks before finishing.
6. If browser or platform-specific behavior changed, perform and report a manual browser smoke test when a browser is available.
7. If a check cannot run, state the exact blocker and leave it unresolved rather than implying success.

## Done when

For every task:

- The requested behavior or documentation is complete and scoped.
- `npm test` and `npm run check` pass, or any blocker is reported explicitly.
- Relevant tests cover behavior changes.
- Documentation matches actual commands, architecture, and supported behavior.
- No vendored/minified or binary files changed unintentionally.
- `AGENTS.md` is updated in the same commit.
- The final report (pull request description or reply, not a file) lists files changed, verification performed and results, and unverified areas.

Additional criteria by change type:

- Audio/effect changes: playback and offline export remain consistent; monitor-only controls stay out of exports.
- Editing changes: `originalBuffer` remains unchanged; undo/redo and selection behavior are verified.
- UI changes: desktop and narrow mobile layouts, keyboard interaction, and accessible status/labels are checked.
- Dependency changes: pins, load order, licenses, vendored files, documentation, and affected export/import flows are updated together.
- Documentation-only changes: commands are traced to repository scripts/configuration and links resolve.

## Approaches that failed

Do not repeat these without new evidence.

- Processing a full pitched version for every slider step: the steps queue up and the clip goes silent. The studio plays a live shifter first and works out only the latest value.
- Restarting a clip at every step of the speed or time stretch slider: each start is cut by the next, so nothing sounds. `glide()` in `studio/engine.js` changes the pace of what is playing, with the live shifter holding the pitch, and `tune` swaps in the fine version when the slider rests. `nearly()` in `assets.js` must always have something to play.
- Ending a clip's source exactly at its last frame: one extra sample plays at cuts. The source lasts half a sample less.
- `DelayNode` with an automatic channel count: it loses its tail when the input changes between mono and stereo. Use `FX.delayOf`.
- `OfflineAudioContext` to change the sample rate: dull highs, and mirror sounds that fool the models.
- Reporting every AI error as lack of memory: it hid a model that could not open. `broken()` in `ai-worker.js` sends the browser's words to Settings, Diagnostics.
- Testing a model only with a small stand-in: it has none of the real operators. ONNX Runtime Web cannot read 64-bit constants, for example, which is why `floatConstants` in `ai-highs.js` rewrites the one in FLowHigh.
- `aria-label` in CSS selectors: labels are translated. Use classes or data attributes.
- Google Picker inside the page (`apis.google.com/js/api.js`): it lives in a frame that needs third-party cookies. Where they are blocked it only shows "Sign in to your Google Account", even with a valid token.
- Reading "no clips" as "empty project" in the studio: tracks and files outlive their clips. The big drop notice shows only when there are no tracks (`refresh()` in `studio/timeline.js`), `hasWork` decides what is worth saving, and `fetchAudio()` reads a file that had no clips when the project opened.
- Hard-panning the halves of a split stereo clip: `StereoPannerNode` adds both channels, so a voice on both sides doubles. `clip.sides` (see `sidesOf` in `studio/model.js`) says what each side plays, `Mix.route` builds it, and splitting only empties one side, so the two tracks add up to the original exactly.
- Forgetting spectrogram tiles that are on screen when there are many tracks: they are asked for again at once and the worker never rests. `trimTiles()` in `studio/assets.js` keeps what the last drawing used.
- Testing the click remover only with made-up tones: it passed there and did almost nothing on real songs, because a click spoils the prediction that finds it. `declick()` in `studio/dsp.js` predicts from both sides and predicts again after each repair. Measure changes to it on dense music.
- Smoothing the noise reduction over every band: it also lowered loud notes. Bands well over the sample are left alone (`sure` in `denoise()`).
- Adding a studio menu without checking `menu(n)` in `tour-modules.js`: the tour finds menus by position.
- Filling every `input[type=range]` of the page from `script.js`: it wrote over the studio's `--to`, in percent, and the track of the slider vanished while it was dragged. `updateRangeFill` leaves `.st-slider` alone.
- Glass HQ's `glass()` on every button: it walks the whole page again whenever anything on it changes, so meters and the clock took the main thread to 92% and playback to 8 frames per second (measured without a graphics card). Only what is held uses it.
- Cancel as the first `<button>` of a dialog form: Enter presses it. The confirm button must be the form's default.
- Rendering in a JavaScript copy of the whole Web Audio API (`web-audio-api` with Tone.js): slower than real time, and its compressor sounds different. `clean-render.js` is about 20 to 50 times faster than real time.

## Known gaps

- The iPhone hiss was reproduced in Chrome with WebKit's own noise formula, and the new renderer was measured in Chrome and in WebKitGTK 2.52 (a bass note: hiss at -106 dB or lower with the usual effects), not on a real iPhone. It matches Chrome's renderer to -60 dB or better, except the repeats of the echo: Chrome plays each one 2.7 ms later.
- WebKit's source also adds noise to what an AudioWorklet receives. Live playback with Clean bass, studio playback and microphone recording on an iPhone may carry some; exports do not.
- Liquid Glass was checked in Chrome on a machine without a graphics card, so its speed on a real one is unknown. Firefox and Safari only blur, by the library's own rules; not tried.
- KARA 2 was compared with a Python reference on a real song with harmonies (33 dB apart with the same sections) and ran in Chrome on the processor only.
- Duality ran on the live site, on the processor, only with a narration: the whole voice went to the lead, and the backing and the instrumental came out almost silent. It was not tried on a song with harmonies.
- WebGPU was not tested with the real files of KARA 2, Duality, Whisper Small, FLowHigh, BS-RoFormer Dereverb and Mel-Band RoFormer. All but the last ran on the processor.
- Click removal was measured with clicks added to two real songs, and noise reduction with made-up hiss; neither was judged by ear on a real bad recording. Quiet clicks under loud music are often missed at the default sensitivity.
- Recording was tested with Chrome's simulated microphone, never with a real interface of two inputs. Stereo editing was measured in Chrome with test tones (each side, live and exported), not in other browsers.
- Firefox, Safari on iPhone and Mac, real phones and a real microphone's delay were not tested.
- Nobody has judged by ear the echo removal and the rebuilt highs.
- Google Drive, its file chooser included, was only tested against a simulated Google, never with a real account.
- Videos with Dolby sound (AC-3, E-AC-3) and AVI, WMV or FLV files are refused with an explanation: no free decoder is bundled for them.
- Editing by text was tested with a made-up transcript in both environments (the exported audio matched the words), not with long real interviews. Filler words are known for Portuguese, English and Spanish; other languages only get sounds of hesitation.
- The studio cannot paste words copied in Simple Mode, or the other way round.
- Simple Mode keeps one autosaved project. Its edited audio goes uncompressed into the project file (about 20 MB per stereo minute at 44.1 kHz), and the parts split by the AI and the undo history stay out.
- Drive saving is manual; nothing is sent in the background.
- Shift does not cover the points of the EQ graph and of automation.
- When the browser has no storage left, a model runs but is not kept, and the text still says it downloads the first time only.
- The AI uses one processor thread, because the pages are not cross-origin isolated.

- No Node version is pinned.
- No lint, formatter, type-check, build, or end-to-end test command is configured.
- No GitHub Actions workflow is checked in.
- GitHub Pages publishing settings are not documented in the repository.
- Automated tests do not exercise real browser audio playback, mobile Safari audio-session behavior, or full codec export flows.
