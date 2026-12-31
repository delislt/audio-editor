# Audio Editor

Free, open source (MIT) audio editor with AI, 100% local, for desktop and mobile browsers. Created by [@ar.fidelis](https://www.instagram.com/ar.fidelis/) ([GitHub](https://github.com/delislt)) for the community.

Live site: https://delislt.github.io/audio-editor/

## Two environments

- **Simple Mode** edits one song at a time with every tool on one page. It is the default choice for phones and older computers and never downloads the studio's code.
- **Studio Mode** is a multitrack editor for computers: timeline, mixer, effects rack, automation, analysis, clip editor and AI tools. It loads when it is opened.

The first visit asks for the language, the environment and the look (full visuals or Performance Mode). Settings also has Liquid Glass, off by default, for computers with a graphics card. Everything can be changed later, in any combination. Switching never closes a project: from the studio, a clip or a copy of the mix can be taken to Simple Mode, and the song of Simple Mode can be brought to the studio.

### Studio Mode

- Clips never change their files. Split, trim, move, copy, ripple, fades with four shapes, equal-power crossfades, gain, speed, pitch, time stretch, reverse, silence removal, normalise, lock, mute and colours, all with undo.
- Stereo clips show the left and right channels one above the other. Each channel has its own volume, mute and phase; they can be swapped, mixed to mono, copied to both sides, normalised separately, split into two tracks and joined again. One channel can be silenced in the selected time only.
- A track can show its clips as a spectrogram, on the mel scale and per channel, worked out as it comes into view.
- Snapping to grid, clips, markers and playhead; time or bars and beats; markers and named regions, each exported as its own file with its title and number; loop region; minimap; metronome.
- Effects on a clip, a track, a bus or the master: tone, five-band EQ with a graph, filters, vocal boost, compressor, limiter, noise gate, de-esser, echo, reverb, 8D orbit, stereo width, chorus, flanger, phaser, distortion, pitch and gain. The 25 presets work here too, and chains can be saved.
- Mixer with peak and RMS meters, sends, buses, groups, master limiter, and LUFS, true peak and correlation (ITU-R BS.1770-4).
- Automation of volume, pan and effect controls.
- Click and pop removal, and noise reduction from a sample of the noise, both with a preview of the result and of what is taken away.
- Auto duck: draws the volume automation that lowers the music while a voice speaks.
- Generated sounds: tones and sweeps, white, pink and brown noise, a click track, and silence inserted on one or every track.
- Volume line on each clip, drawn over the waveform; it follows trims, splits and speed. A time tool selects any stretch, over clips too, and one part of a clip can be raised or lowered at once.
- Recording onto tracks with a choice of microphone, mono, stereo or one input of an interface, a level meter before recording, latency correction, freeze, render to a new track, make one clip.
- AI splitting puts each part on its own track, in time with the original; the parts add up to the original exactly.
- Projects are saved on the device while you work, and as an `.aepj` file (a ZIP with `project.json` and the audio) that opens anywhere.
- Export of the project, the selected time, the loop, a track with its group, every track, or clips, in every audio format and as video. Nothing is normalised unless asked.

## Features

Both environments share the import and export formats, presets, AI models, themes and languages. The list below describes Simple Mode and the site.

- Imports MP3, WAV, FLAC, M4A/AAC and OGG with drag and drop, a file picker or Google Drive.
- Imports the sound of MP4, MOV, MKV, WebM and TS videos, on the device: the audio is copied without being encoded again, with a choice when there are several tracks, progress and cancel. Dolby sound and AVI are not supported.
- Displays file name, duration, size and detected format.
- Play, pause, stop, seek, monitor volume, back 10 seconds and forward 10 seconds.
- Zoomable and horizontally scrollable waveform with touch, pen and mouse selection.
- Trim, cut, copy, paste, delete, reverse, fade in, fade out, normalize and remove silence.
- Bounded Undo/Redo history and immutable original audio for Reset All and Original/Modified comparison.
- Independent Speed/Tempo and Pitch through one continuous Tone.js player plus a fully wet dedicated pitch processor, without layered grain sources.
- Fine tuning in cents, processing gain, Bass/Mid/Treble and five configurable advanced EQ bands.
- Reverb, echo, pan, 8D orbit, vocal boost, stereo width, distortion, high-pass, low-pass, compressor and limiter.
- 25 complete factory presets, including Club Bathroom and four progressively slowed profiles tuned for cleaner ambience.
- Versioned custom presets stored locally with save, apply, rename and delete actions. They can be exported to a file, all or one, and imported on another device, together with the studio's effect chains.
- Output metering with peak, RMS and clipping indication after the processing chain.
- Full-track automatic clipping protection that adjusts processing gain only when necessary and enables a -1 dB limiter.
- A workspace menu for the editor panels; on a phone it sits at the bottom with a play button.
- Offline export that uses the same effect graph as playback.
- Loop playback of the selection (or the whole track), a live frequency spectrum, and automatic tempo (BPM) and key detection.
- Make mono, plus mixing or inserting another audio file at the playhead with an adjustable level.
- Microphone recording straight into a new session.
- Optional loudness matching on export (-14, -16 or -9 LUFS, BS.1770 integrated loudness) with a lookahead limiter at -1 dBFS.
- MP4 video export (vertical, square or landscape) with an animated spectrum in the preset colours, via WebCodecs and Mediabunny.
- AI panel, on the device: split a song into parts to mute, solo, mix or save (experimental), and remove noise from voice recordings. The model is chosen by hand or recommended for the device, with a warning before heavy ones. Audio is never uploaded; each model is downloaded once.
- Edit by text: Whisper turns speech into text with the time of each word, and the audio is then edited like a document. Click a word to go there; cut, copy, paste, delete or drag words and the audio follows; search; correct the text without touching the audio; undo and redo. It finds filler words, long pauses and repeated words, and removes only what is confirmed. Saves TXT, SRT or VTT, or puts the captions in the MP4 with your own size, place and colours. Works in both environments. Many languages, chosen or detected.
- Audio to MIDI: Basic Pitch finds the notes of the song, the selection or the split parts and saves a `.mid`, one track each. Sensitivity, note limits, beat grid and a one-note-at-a-time option change the result without running the AI again.
- Text to speech: Kokoro reads a text in Portuguese (Brazil) or English with nine voices. Listen first, then open it, insert it, mix it over the song, put it on the studio timeline or save a WAV.
- Remove echo and Rebuild the highs, for voice recordings, with original and processed side by side before anything changes.
- These tools work on the whole song, the selection, or the selected clips and time in the studio. Undo brings the original back.
- Landing page at `/` with a playable preset demo; the editor lives at `/painel/`. `/painel/#use=<preset key>` opens it with a factory preset applied, and `/painel/#mode=simple` or `#mode=studio` in that environment.
- Preset search, and ten interface transitions in `motion.js` (edge glow, arc paths, squash and stretch, text morph, stagger, genie, icon swap, odometer, icon to search bar, ring to checkbox). Reduce Motion turns them off.
- Metadata editor: title, artist, album, album artist, genre, year, track, comment and cover art, read from the imported file and written to MP3 (ID3v2.3), WAV (LIST/INFO and id3 chunks), FLAC, M4A and MP4 video exports.
- Shareable preset links: the effect settings travel in the URL fragment and are validated before they are applied.
- An animated lava-lamp background in the active preset's colours (static when Reduce Motion is on).
- Clean bass (experimental, off by default): an AudioWorklet lookahead limiter (`limiter-worklet.js`) replaces the standard limiter and adds headroom when EQ boosts are high. It applies to playback and export, is remembered per browser, and falls back to the standard limiter where AudioWorklet is unavailable.
- Real WAV 16/24-bit, MP3, FLAC and M4A/AAC output with sample-rate, channel, bitrate and filename settings.
- Performance Mode: automatic on phones and weak computers, or set by hand in Settings. A still background, no shadows or decorative motion, fewer screen updates and smaller memory budgets; exported audio is not affected.
- The open project (original file, edits, settings, metadata) is saved in IndexedDB and offered again after a reload or a crash.
- Exports are encoded in a Web Worker with real progress and a Cancel button.
- Device detection from processor threads, memory and the graphics card name, with a Device power setting to correct it. It decides which AI models are recommended.
- A first-visit dialog for language, environment and look, a short tutorial with balloons, and 13 tutorials in Settings, one for each area of both environments, that point at the real controls and can be skipped or repeated.
- An AI model manager (author, licence, version, size, memory, limits, download, progress, delete) and a Diagnostics page with browser support, memory estimates and recent errors.
- Works offline after the first visit (`sw.js`), and can be installed as an app. AI models work offline once downloaded.
- English and Portuguese (Brazil), picked from the browser language. A choice in Settings or with the flag on the landing page is remembered. A new language is one file in `locales/` plus one line in `i18n.js`.
- No backend or build step. The project remains deployable directly to GitHub Pages.

### Projects and Google Drive

Both environments save a project file (`.aepj`) with the audio and every setting, which opens on any device. With a Google Cloud client set in `GOOGLE_CLIENT_ID` (`loader.js`), people can also keep projects in their own Google Drive, import audio and video from it, and save exports there. It is optional, free, has no server, and uses the `drive.file` permission, which only shows the files this site created. The [privacy page](https://delislt.github.io/audio-editor/privacy/) explains it.

To set up the client: enable the Google Drive API and the Google Picker API in a Google Cloud project, publish an External consent screen with the scope `drive.file`, and create an OAuth client of type Web application with the site's origin and, as an authorized redirect URI, the address of `google/` (`https://delislt.github.io/audio-editor/google/`), where Google comes back after someone chooses files. Add `http://localhost:4173` too for local tests. There is no secret to store.

## Architecture

- `audio-editor-core.js` contains browser-independent buffer editing, selection, history, filename, preset and validation logic.
- `audio-engine.js` owns the single real-time Tone.js/Web Audio graph and the iOS audio-session unlock path.
- `export-engine.js` renders the shared processing graph through `Tone.OfflineContext` and encodes the selected format.
- `clean-render.js` renders exports in Safari, whose privacy protection adds noise to the browser's own renderer.
- `script.js` coordinates the central editor state, DOM, waveform, presets and user operations.
- `originalBuffer` remains unchanged. Destructive edits replace only `workingBuffer`; effects remain non-destructive.

The processing order is:

`Source → Time/Pitch → Simple/Advanced EQ → Filters → Vocal processing → Stereo width/Pan → Distortion → Echo/Reverb → Gain → Compressor/Limiter → Meter → Monitor output`

### Studio

`Clip → fades → clip gain → clip effects → track gain → track effects → fader and its automation → pan → mute → sends and output → bus → master effects → master fader → limiter → meter → monitor`

- `studio/model.js` is the project as plain data in whole frames at 48 kHz. Undo keeps text copies of it, never audio.
- `studio/engine.js` builds one graph, `Mix`, for playback and for export, so both sound the same. Effects that answer late are measured and every other path waits for them.
- `studio/assets.js` keeps one decoded copy of each file. Pitch, stretch and reverse are worked out in a worker (`dsp-worker.js`) and can be thrown away.
- `studio/worklets.js` has the meters, recorder, compressor, gate, de-esser and pitch shift.
- Rendering happens at 48 kHz and is converted to 44.1 kHz with a sinc filter in the worker.

Player volume is monitor-only and is intentionally excluded from exports. Processing Gain is included.

## AI models

| Level | Splitting | Parts | Download | Runs on |
| --- | --- | --- | --- | --- |
| Lightweight | [Spleeter](https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems-fp16) (Deezer, MIT) | 2 | 39 MB | CPU |
| Balanced | [HTDemucs](https://huggingface.co/timcsy/demucs-web-onnx) (Meta, MIT) | 4 | 181 MB | GPU or CPU |
| Advanced | [HTDemucs 6 parts](https://huggingface.co/yanivbl/stem-splitter-htdemucs-6s) (Meta, MIT) | 6 | 216 MB | GPU or CPU |
| Professional | [Mel-Band RoFormer](https://huggingface.co/audiojs/mel-roformer) (Kimberley Jensen, MIT) | 2 | 464 MB | GPU only |

| Level | Lead and backing vocals | Download | Runs on |
| --- | --- | --- | --- |
| Balanced | [UVR MDX-NET KARA 2](https://github.com/TRvlvr/model_repo) (Ultimate Vocal Remover, MIT), after a splitting model | 53 MB | GPU or CPU |
| Professional | [Duality + KARA 2](https://huggingface.co/musetric/mel-band-roformer-duality-kara2-student-onnx) (Musetric, from Ultimate Vocal Remover models, Apache-2.0) | 242 MB | GPU or CPU |

Noise removal: RNNoise (Lightweight, included) and [DeepFilterNet 3](https://github.com/lofcz/DeepFilterNet) (Balanced, 34 MB). Meta released the HTDemucs code under MIT and does not state a separate licence for the weights.

| Tool | Model | Download | Runs on | Licence |
| --- | --- | --- | --- | --- |
| Transcript | [Whisper Base](https://huggingface.co/onnx-community/whisper-base_timestamped) (OpenAI, int8) | 79 MB | CPU | Apache-2.0 |
| Transcript | [Whisper Small](https://huggingface.co/onnx-community/whisper-small_timestamped) (OpenAI, q4) | 302 MB | GPU or CPU | Apache-2.0 |
| Audio to MIDI | [Basic Pitch](https://github.com/spotify/basic-pitch) (Spotify) | included | CPU | Apache-2.0 |
| Text to speech | [Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) (hexgrad, q8) | 92 MB and 0.5 MB a voice | CPU | Apache-2.0 |
| Remove echo | WPE, a published formula and not a trained AI ([audiojs](https://github.com/audiojs/audio)) | included | CPU | MIT |
| Remove echo | [BS-RoFormer Dereverb](https://huggingface.co/audiojs/dereverb-room) (anvuew) | 60 MB | GPU or CPU | GPL-3.0 |
| Rebuild the highs | [FLowHigh](https://huggingface.co/AudioSRonnx/flowhigh) (Jun-Hak Yun and others) with BigVGAN (NVIDIA) | 199 MB | GPU or CPU | MIT |

- The GPL-3.0 weights are not part of this site. The browser fetches them from their author's page when a person asks for them, and the manager shows the licence.
- Kokoro normally uses espeak-ng (GPL-3.0) to turn text into sounds. Here `ai-speech.js` does it with its own rules for Portuguese and the CMU dictionary for English.
- Nothing downloads before the person starts a tool or presses Download. Every file is pinned to a revision and checked with SHA-256.

## Dependencies

| Dependency | Version | License | Purpose |
| --- | --- | --- | --- |
| Tone.js | 14.8.49 | MIT | Web Audio graph, single-source speed, dedicated pitch processing and offline rendering |
| lamejs | 1.2.1 | LGPL-3.0 | Client-side MP3 encoding |
| @wasm-audio-decoders/flac | 0.2.10 | MIT | Reliable FLAC import where native browser decoding is unavailable |
| Liquid Glass | 2.0.0 | MIT | The optional glass look, downloaded only when it is turned on |
| @glass-hq/liquid-glass | 0.1.3 | MIT | The lens of sliders and switches in the optional glass look, bundled without React |
| Lucide | 1.27.0 | ISC | Interface icons; only the ones in use are bundled in `icons.js` |
| Mediabunny | 1.53.0 | MPL-2.0 | FLAC and MP4 container output |
| @mediabunny/flac-encoder | 1.53.0 | MPL-2.0 | Real libFLAC WebAssembly encoding |
| @mediabunny/aac-encoder | 1.53.0 | MPL-2.0 | AAC-LC WebAssembly encoding for M4A output, including Safari fallback |
| Geist / Bricolage Grotesque (Fontsource) | 5.3.1 / 5.3.2 | OFL-1.1 | Self-hosted interface and display typefaces under `vendor/fonts/` |

Surfaces are solid colours with a thin edge: no blur, no filter over live content and no library. Buttons, sliders and switches are native elements styled in `styles.css`; the moving background is five gradients that only change `transform`.

Mediabunny and its codec extensions are version-pinned under `vendor/mediabunny-1.53.0/` so FLAC and M4A/AAC export does not depend on a runtime package CDN. The bundled MPL-2.0 license is included beside those files.

Tone.js drives one continuous `Player` for speed and a fully wet `PitchShift` node for independent transposition. The dry and shifted signals are never mixed while pitch is active, and the player rate remains tied only to the Speed/Tempo control. Dedicated WebAssembly encoders are used only where browser APIs do not provide portable static-site encoding.

## Development and verification

No compilation or dependency installation is required. The repository has no lockfile and `package.json` contains no dependencies.

### Prerequisites

- Node.js with support for `node --test`. A specific Node version is not pinned.
- Python 3 if you want to run the documented local static server.

### Run locally

From the repository root:

```sh
python3 -m http.server 4173
```

Open `http://localhost:4173/`. Use the HTTP server instead of opening `index.html` through a `file://` URL so asset loading is closer to GitHub Pages.

### Automated checks

```sh
npm test
npm run check
```

- `npm test` runs `node --test tests/*.test.js`.
- `npm run check` syntax-checks every JavaScript file of the site.
- The test suite covers selection and waveform coordinates, buffer editing, sample-rate/channel-aware paste, fades, reverse, normalization, silence removal, bounded history, filenames, presets, dB conversions, export settings, DOM references and static dependency order.

This repository does not currently define build, lint, formatting, type-check or end-to-end browser-test commands. It also has no checked-in GitHub Actions workflow.

### Browser smoke test

For user-facing or audio changes, load an audio file in a desktop browser and verify the affected controls, playback and at least one affected export format. Changes involving responsive behavior or audio-session startup should also be checked on a narrow viewport and, when available, mobile Safari.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Space | Play / Pause |
| Shift, while dragging a slider | Moves it ten times finer |
| J / L | Back / Forward 10 seconds |
| Ctrl/Cmd + Z | Undo |
| Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y | Redo |
| Ctrl/Cmd + C / X / V | Copy / Cut / Paste using the editor clipboard |
| Delete / Backspace | Delete selection |

The studio lists its own shortcuts under View, Keyboard shortcuts.

Shortcuts are not intercepted while typing in an input, textarea or select.

## Browser notes

The app centralizes audio startup around the first user gesture, resumes the shared context when necessary and does not create a new `AudioContext` for every operation. FLAC decoding has WebAssembly and native fallback paths. Pointer Events power waveform selection on mouse and touch devices.

All the processing stays on the user's device. The editor reuses Web Audio channel storage for its data views, keeps history byte-bounded and renders only the visible slice of a zoomed waveform. Large files and long, high-quality exports still require browser memory proportional to decoded and rendered audio duration.


### Limits worth knowing

- Browsers may erase what a site saves, above all when space is short. Keep important projects as `.aepj` files.
- Decoded audio takes about 23 MB of memory for each stereo minute at 48 kHz. Exporting needs about two more copies of the exported length for a moment; the studio warns first.
- Changing the speed of a clip uses the browser's own interpolation; pitch and time stretch use a finer method.
- A preset can sound up to about 3 dB different in the low end in the studio when it uses the compressor, because the studio's compressor behaves the same in every browser and the built-in one does not.
- Buses feed the master, not other buses. There is a `.mid` export but no MIDI tracks, and no plug-in format such as VST.
- FLowHigh is slow without a graphics card, and it was made for speech.
- Mel-Band RoFormer needs a graphics card and was only tested with a small stand-in model in automated runs.
- The editor stays at `/painel/`: links and saved shortcuts already point there.

## Contributors

Thanks to everyone who helps improve Audio Editor.

<a href="https://github.com/delislt/audio-editor/graphs/contributors"><img src="https://contrib.rocks/image?repo=delislt/audio-editor" alt="Contributors to Audio Editor"></a>

- [@delislt](https://github.com/delislt): creator and maintainer
- [@maximillions-dev](https://github.com/maximillions-dev): fixed missing tags in odd-length 24-bit mono WAV exports ([#11](https://github.com/delislt/audio-editor/pull/11))

Found a bug or have an idea? Open an [issue](https://github.com/delislt/audio-editor/issues) or send a pull request.
