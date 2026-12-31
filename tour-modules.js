'use strict';

// The complete tutorials: one short module for each area, all pointing at the
// real controls. `steps(host)` gives [{ target, title, text, before }]; what is
// not on the screen, such as a panel a phone hides, is skipped. `host` comes
// from script.js. Words in locales/pt-BR.tour.js.
(function (root) {
  const { document } = root;
  const one = (selector) => () => document.querySelector(selector);
  const wait = (ms) => new Promise((resolve) => { root.setTimeout(resolve, ms); });
  const until = async (test, tries = 40) => { for (let i = 0; i < tries; i++) { if (test()) return true; await wait(100); } return false; };

  // ---------------- Simple Mode ----------------
  // Opens one panel of Simple Mode and closes nothing.
  const panel = (id) => () => { const node = document.getElementById(id); if (node && !node.open) node.open = true; };
  const inPanel = (id, selector, title, text) => ({ before: panel(id), target: one(selector), title, text });

  // ---------------- Studio Mode ----------------
  const showPanel = (host, id) => () => { const app = host.studio(); if (app && app.view.bottom !== id) app.showPanel(id); };
  const pane = (host, key) => () => { const app = host.studio(); if (app && (!app.view[key] || app.view.max)) { app.view.max = false; if (!app.view[key]) app.togglePane(key); else app.layout(); } };
  const tab = (host, id) => () => { pane(host, 'browser')(); const app = host.studio(); app.browser.tab = id; app.refresh(); };
  const pickClip = (host) => () => { const app = host.studio(); if (app.selection.size) return; const track = app.project.tracks.find((item) => item.clips.length); if (track) { app.selectClips([track.clips[0].id]); app.selectTrack(track.id, true); } };
  const menu = (n) => () => document.querySelectorAll('.st-menus button')[n] || document.querySelector('.st-all-menus');

  const STUDIO_START = (host) => [
    { target: one('.st-tools'), title: 'Welcome to the studio', text: 'Here you work with many tracks. Start by importing audio or video, or drag files to the timeline.' },
    { target: one('.st-timeline'), title: 'The timeline', text: 'Each track holds clips you can move, cut and overlap. The original files never change.' },
    { target: one('.st-panel-tabs'), title: 'The work panels', text: 'Mixer, effects, analysis, automation, clip editor and AI open down here.' },
    { target: menu(3), title: 'There is a tutorial for each part', text: 'Open them whenever you want in View, Tutorials, or in Settings.' },
  ];

  // ---------------- The text editor ----------------
  const openText = (host) => async () => {
    if (document.querySelector('.tx')) return;
    const app = host.studio(); if (app) { pickClip(host)(); app.run('aiTranscript'); } else host.openLab('transcript');
    await until(() => document.querySelector('.tx'));
  };
  const hasText = () => Boolean(document.querySelector('.tx-main:not([hidden])'));
  const TEXT = [
    { target: one('.tx-text'), title: 'Your audio, in writing', text: 'Click a word to go to it. While the audio plays, the word being said is highlighted.' },
    { target: one('.tx-bar'), title: 'Edit as in a document', text: 'Select words and cut, copy, paste or delete them: the audio changes with them. You can also drag a selection to another place.' },
    { target: one('.tx-find'), title: 'Find a word', text: 'Every place where it appears is marked in the text. Enter goes to the next one.' },
    { before: () => { document.querySelector('.tx-side').open = true; }, target: one('.tx-aside .tx-side'), title: 'Clean up the speech', text: 'Finds filler words, long pauses and repeated words. You choose what goes before anything is removed.' },
    { target: () => document.querySelectorAll('.tx-aside .tx-side')[1], title: 'Take the text with you', text: 'Save the transcript as text, or as subtitles in SRT or VTT.' },
    { target: () => document.querySelectorAll('.tx-aside .tx-side')[2], title: 'Captions in a video', text: 'Choose the size, place and colors, and export a video with the captions in it.' },
  ];
  const textModule = (mode) => ({
    id: `${mode}-text`, group: mode, mode, song: true, title: 'Editing by text', text: 'Transcribe speech and edit the audio like a document.',
    steps: (host) => [
      { before: openText(host), target: one('.tx-setup'), title: 'From speech to text', text: 'Choose the language, or let the AI find it. The first time, the browser downloads the model; after that it works offline.' },
      ...(hasText() ? TEXT : [{ target: one('.tx .lab-run'), title: 'Transcribe', text: 'Press Transcribe when the audio has speech. As soon as the text appears, the tutorial shows how to edit it.' }]),
    ],
    // The second half waits for a text to exist, as long as the window is open.
    after: async (host, run) => { if (hasText()) return; while (document.querySelector('.tx')) { if (hasText()) { await wait(700); await run(TEXT); return; } await wait(500); } },
  });

  const projectSteps = (host) => [
    { before: async () => { if (!document.querySelector('.projects')) host.openProjects(); await until(() => document.querySelector('.projects .pj-part')); }, target: one('.projects .pj-part'), title: 'The project file', text: 'An .aepj file keeps the original audio, your edits and every setting. Save one to go on later or on another device.' },
    { target: () => document.querySelectorAll('.projects .pj-part')[1], title: 'Your Google Drive', text: 'Connecting is optional. Projects go straight to your own Drive, and you can bring audio and video from it.' },
  ];
  const closeWindows = async () => { document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()); };

  const GROUPS = [['simple', 'Simple Mode'], ['studio', 'Studio Mode'], ['any', 'In both modes']];
  const MODULES = [
    { id: 'simple-start', group: 'simple', mode: 'simple', title: 'First steps', text: 'Bring in audio or video, record, and use projects.', steps: () => [
      { target: one('#uploadSection'), title: 'Bring in audio or video', text: 'Drop a file here or click to choose. From a video, only the sound comes in, at its original quality.' },
      { target: one('#recordBtn'), title: 'Record your voice', text: 'Record from the microphone and edit right away.' },
      { target: one('#driveImportBtn'), title: 'From Google Drive', text: 'Choose a song or a video from your Drive, without downloading it first.' },
      { target: one('#projectOpenBtn'), title: 'Go on with a project', text: 'Open a project you saved in a file or in Google Drive.' },
      { target: one('.editor-mode-toggle'), title: 'Two editors', text: 'Simple Mode edits one song at a time. Studio Mode works with many tracks. Switch whenever you want.' },
      { target: one('#settingsBtn'), title: 'Settings', text: 'Language, performance, AI models and these tutorials are here.' },
    ] },
    { id: 'simple-listen', group: 'simple', mode: 'simple', song: true, title: 'Listen and shape the sound', text: 'Waveform, playback, presets, speed, pitch and effects.', steps: () => [
      { target: one('#waveformStage'), title: 'The waveform', text: 'Drag to select a part. Click to go to a point. The buttons above zoom in and out.' },
      { target: one('.playback-controls'), title: 'Playback', text: 'Play, stop, loop and jump 10 seconds. Original and Modified let you compare.' },
      { target: one('.meter-row'), title: 'Watch the level', text: 'If clipping shows up, Auto prevent clipping finds the right gain for the whole song.' },
      { target: one('.presets-section'), title: 'Presets', text: 'Slowed, nightcore, 8D and more: one click applies a whole set of effects. You can save your own.' },
      inPanel('basicPanel', '#basicPanel', 'Basic controls', 'Speed, pitch, bass, treble, reverb and delay. Hold Shift while dragging for fine control.'),
      inPanel('advancedPanel', '#advancedPanel', 'Advanced effects', 'Five-band EQ, filters, compressor, limiter, stereo width and distortion.'),
      inPanel('historyPanel', '#historyPanel', 'Undo without fear', 'Go back and forward in your edits, or go back to the original audio.'),
    ] },
    { id: 'simple-edit', group: 'simple', mode: 'simple', song: true, title: 'Cut and assemble', text: 'Cuts, fades, silence and more than one file.', steps: () => [
      { target: one('#waveformStage'), title: 'Select first', text: 'Drag over the waveform to choose the part to edit.' },
      inPanel('editPanel', '.edit-actions', 'Edit the selection', 'Keep only the selection, cut, copy, paste, delete, reverse, or apply a fade in or fade out.'),
      inPanel('editPanel', '#editPanel [data-lab="transcript"]', 'For speech, edit by text', 'In podcasts and interviews it is quicker to delete the words than to look for them in the waveform.'),
      inPanel('editPanel', '#insertTrackBtn', 'Add another file', 'Mix a second audio over this one, such as background music, or insert it at the playhead.'),
      inPanel('editPanel', '.remove-silence-row', 'Remove silence', 'Set what counts as silence and close every empty space at once.'),
    ] },
    { id: 'simple-ai', group: 'simple', mode: 'simple', song: true, title: 'AI tools', text: 'Split songs, clean voices, and more, all on your device.', steps: () => [
      { before: panel('aiPanel'), target: () => { const intro = document.getElementById('splitIntro'); return intro && !intro.hidden ? intro : document.getElementById('stemMixer'); }, title: 'Split a song', text: 'Take the vocals off for karaoke, or keep only them. The model runs on your device, without uploading the song.' },
      inPanel('aiPanel', '#voicesIntro', 'Remove backing vocals', 'Separates the lead voice from the backing vocals. Use it for a clean lead, or for karaoke that keeps the choir.'),
      inPanel('aiPanel', '.ai-denoise', 'Remove noise', 'Cleans hiss, fans and street noise from voice recordings.'),
      inPanel('aiPanel', '#aiPanel [data-lab="transcript"]', 'Edit by text', 'Transcribes speech and lets you edit the audio by the words.'),
      inPanel('aiPanel', '#aiPanel [data-lab="notes"]', 'Audio to MIDI', 'Turns a melody into a .mid file for any music program.'),
      inPanel('aiPanel', '#aiPanel [data-lab="speech"]', 'Text to speech', 'Creates a narration from a text, in Portuguese or English.'),
      inPanel('aiPanel', '#aiPanel [data-lab="room"]', 'Remove echo', 'Takes the sound of the room off a voice recording.'),
      inPanel('aiPanel', '#aiPanel [data-lab="highs"]', 'Rebuild the highs', 'Gives clarity back to muffled voices, such as phone recordings.'),
      { target: one('#settingsBtn'), title: 'Manage the models', text: 'In Settings, the model manager downloads models ahead of time and deletes them to free up space.' },
    ] },
    textModule('simple'),
    { id: 'simple-export', group: 'simple', mode: 'simple', song: true, title: 'Export', text: 'Tags, formats, loudness and video.', steps: () => [
      inPanel('metadataPanel', '#metadataPanel', 'Title, artist and cover', 'What you write here is saved in the file and shows up in music players.'),
      inPanel('exportPanel', '.format-options-v3', 'Choose the format', 'WAV and FLAC keep everything. MP3 and M4A are smaller, for sharing.'),
      inPanel('exportPanel', '#exportLoudness', 'Loudness', 'Match the level that Spotify, YouTube and podcasts use.'),
      inPanel('exportPanel', '#exportPlace', 'Where to save', 'On this device, or straight to your Google Drive.'),
      inPanel('exportPanel', '#downloadBtn', 'Export', 'What you hear is what is exported, effects included. The volume of the player does not count.'),
      inPanel('exportPanel', '#videoExportBtn', 'A video for social media', 'Creates an MP4 with the animated spectrum, vertical, square or wide.'),
    ] },

    { id: 'studio-start', group: 'studio', mode: 'studio', song: true, title: 'Timeline and clips', text: 'Import, move, cut and join clips on many tracks.', steps: (host) => [
      { target: one('.st-tools'), title: 'Timeline tools', text: 'Add tracks, import audio or video, and choose a tool: move clips (V), select time (T), split (C) or draw the volume (E).' },
      { target: one('.st-timeline'), title: 'Clips on tracks', text: 'Drag a clip to move it and its edges to trim it. Overlap two clips to make a crossfade. Click with the right button to see every action.' },
      { target: () => document.querySelectorAll('.st-tools .st-icon')[4], title: 'Snap', text: 'Makes clips stick to the grid, to other clips and to markers. The arrow beside it chooses which.' },
      { target: one('.st-ruler-wrap'), title: 'Markers and regions', text: 'Press M to leave a marker. With some time selected, M makes a region: name it, move its ends, and export each region as its own file.' },
      { target: one('.st-transport-main'), title: 'Transport', text: 'Play, record, loop, metronome and BPM. The headphone volume does not change the export.' },
      { before: pane(host, 'browser'), target: one('.st-browser'), title: 'Files, presets and effects', text: 'Everything you import is listed here. Drag files, presets and effects to the timeline.' },
      { before: () => { pickClip(host)(); pane(host, 'inspector')(); }, target: one('.st-inspector'), title: 'Inspector', text: 'Shows the settings of what is selected: gain, fades, speed, pitch and effects of the clip or the track.' },
      { target: menu(1), title: 'Every command', text: 'The menus list all the actions with their shortcuts. Press ? to see the shortcuts together.' },
    ] },
    { id: 'studio-mix', group: 'studio', mode: 'studio', song: true, title: 'Mixer and effects', text: 'Volumes, pan, buses, effects rack and analysis.', steps: (host) => [
      { before: showPanel(host, 'mixer'), target: one('.st-panel.mixer'), title: 'Mixer', text: 'One channel for each track, with fader, pan, mute, solo and meters. The master is the sum of all.' },
      { before: showPanel(host, 'mixer'), target: one('.st-panel-tabs'), title: 'Buses and sends', text: 'Create a bus to treat several tracks together, or to share one reverb through the sends in the Inspector.' },
      { before: () => { pickClip(host)(); showPanel(host, 'effects')(); }, target: one('.st-panel.effects'), title: 'Effects rack', text: 'Add effects to the clip, the track, a bus or the master. The sound goes through them from left to right.' },
      { target: menu(2), title: 'Tools menu', text: 'Remove clicks and noise, lower the music under a voice, or generate tones, noise and silence.' },
      { before: showPanel(host, 'analysis'), target: one('.st-panel.analysis'), title: 'Audio analysis', text: 'Spectrum, loudness in LUFS, true peak and stereo image, to check the mix before exporting.' },
      { target: one('.st-track'), title: 'Spectrogram', text: 'The menu of a track can show its clips as a spectrogram, with low sounds at the bottom and loud ones lighter. It makes noises and breaths easy to find.' },
    ] },
    { id: 'studio-automation', group: 'studio', mode: 'studio', song: true, title: 'Automation', text: 'Make volume, pan and effects change over time.', steps: (host) => [
      { before: () => { pickClip(host)(); showPanel(host, 'automation')(); }, target: one('.st-panel.automation'), title: 'Automation', text: 'Choose a control, such as volume or an effect. The line says its value at each moment.' },
      { before: showPanel(host, 'automation'), target: one('.st-panel.automation canvas'), title: 'Draw the line', text: 'Click to add a point and drag to move it. Delete removes the selected point.' },
    ] },
    { id: 'studio-clip', group: 'studio', mode: 'studio', song: true, title: 'Clip editor and AI', text: 'Detailed cuts, tempo, key and AI on the timeline.', steps: (host) => [
      { before: pickClip(host), target: one('.st-inspector'), title: 'Stereo channels', text: 'A stereo clip shows the left channel above and the right one below. Press L or R to mute one; the inspector changes the volume of each, swaps them or puts them on two tracks.' },
      { before: () => { pickClip(host)(); showPanel(host, 'clip')(); }, target: one('.st-panel.clip'), title: 'Clip editor', text: 'Shows the clip up close. Select a part to cut it out, keep it or apply fades.' },
      { before: () => { pickClip(host)(); showPanel(host, 'ai')(); }, target: one('.st-panel.ai'), title: 'AI in the studio', text: 'Splitting a song puts vocals, drums and bass on their own tracks, in sync with the original.' },
      { before: showPanel(host, 'ai'), target: one('.st-ai-more'), title: 'More AI', text: 'Edit by text, audio to MIDI, narration, echo and highs also work on the selected clips.' },
    ] },
    textModule('studio'),
    { id: 'studio-export', group: 'studio', mode: 'studio', song: true, title: 'Projects and export', text: 'Save, import and export in the studio.', steps: (host) => [
      { target: one('.st-title'), title: 'The project', text: 'It is saved on this device while you work. Click the name to change it.' },
      { target: menu(0), title: 'File menu', text: 'Save an .aepj file with all the audio, open another project, or use Google Drive.' },
      { before: tab(host, 'projects'), target: one('.st-browser'), title: 'Your projects', text: 'The projects of this device are listed here.' },
      { target: one('.st-export'), title: 'Export', text: 'Export the whole project, the selected time, each track in its own file, or a video.' },
    ] },

    { id: 'projects', group: 'any', mode: 'any', title: 'Projects and Google Drive', text: 'Keep your work and open it on another device.', steps: projectSteps, after: closeWindows },
  ];

  root.AudioEditorTourModules = { GROUPS, MODULES, STUDIO_START };
  if (typeof module === 'object' && module.exports) module.exports = root.AudioEditorTourModules;
})(typeof window !== 'undefined' ? window : globalThis);
