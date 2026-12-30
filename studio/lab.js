'use strict';

// What the shared AI windows (../ai-lab.js) may do to a studio project. They
// work on the selected clips, or on the part of them inside the selected time.
// A transcript belongs to a file, in the time of that file, so every cut, move
// and copy of its clips keeps the words in place.
(function (root) {
  const M = root.StudioModel;
  const { RATE } = M;
  const usable = (found) => found && !found.track.frozen && found.track.type !== 'bus';

  function stage(app, tool) {
    const T = root.AudioEditorTranscript;
    let tracks = new Set();
    // The selected clips or, once an edit left none of them, all on their tracks.
    const chosen = () => { const found = [...app.selection].map((id) => M.find(app.project, id)).filter(usable); if (!found.length) app.project.tracks.filter((track) => tracks.has(track.id)).forEach((track) => track.clips.forEach((clip) => { const own = M.find(app.project, clip.id); if (usable(own)) found.push(own); })); return found.sort((a, b) => a.clip.start - b.clip.start); };
    if (tool !== 'speech') {
      if (!chosen().length) { app.message('Select a clip first.', 'info'); return null; }
      if (chosen().some(({ clip }) => !app.bank.buffer(clip.assetId))) { app.message('The audio of this clip is still loading.', 'error'); return null; }
      if (tool === 'transcript' && chosen().some(({ clip }) => clip.reverse)) { app.message('A reversed clip cannot be transcribed. Turn Reverse off first.', 'info'); return null; }
    }
    tracks = new Set(chosen().map(({ track }) => track.id));
    const name = () => app.host.core.sanitizeBaseName(app.project.metadata.title || app.project.name);
    // The span of a clip to work on, on the timeline.
    const spanOf = (clip) => { const range = app.range; const from = range ? Math.max(clip.start, range.from) : clip.start; const to = range ? Math.min(M.clipEnd(clip), range.to) : M.clipEnd(clip); return to - from > 480 ? [from, to] : null; };
    const pieces = () => chosen().map(({ clip }) => {
      const span = spanOf(clip); if (!span) return null; const buffer = app.bank.buffer(clip.assetId); const scale = buffer.sampleRate / RATE; const rate = M.clipRate(clip);
      const inside = clip.reverse ? [M.clipEnd(clip) - span[1], M.clipEnd(clip) - span[0]] : [span[0] - clip.start, span[1] - clip.start];
      const from = Math.max(0, Math.floor((clip.offset + inside[0] * rate) * scale)); const to = Math.min(buffer.length, Math.ceil((clip.offset + inside[1] * rate) * scale));
      return { clip: clip.id, assetId: clip.assetId, name: clip.name, span, from, sampleRate: buffer.sampleRate, offset: span[0] / RATE, channels: Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).slice(from, to)) };
    }).filter(Boolean);

    // The words of every clip on the chosen tracks, in the time of the project.
    // `refs` says which word of which file each one is.
    let refs = [];
    function transcript() {
      const found = []; let language = '';
      app.project.tracks.filter((track) => tracks.has(track.id)).forEach((track) => track.clips.forEach((clip) => {
        const asset = app.project.assets[clip.assetId]; const own = asset && asset.transcript; if (!own || clip.muted || clip.reverse) return; language = language || own.language;
        const rate = M.clipRate(clip); const first = clip.offset; const last = clip.offset + M.sourceLength(clip); 
        own.words.forEach((word, i) => { const middle = (word.a + word.b) / 2 * RATE; if (middle < first || middle > last) return; const at = (time) => (clip.start + (Math.min(last, Math.max(first, time * RATE)) - first) / rate) / RATE; const next = { t: word.t, a: at(word.a), b: Math.max(at(word.a) + 0.01, at(word.b)) }; if (word.n) next.n = 1; found.push([next, { asset: clip.assetId, i, track: track.id }]); });
      }));
      found.sort((x, y) => x[0].a - y[0].a); refs = found.map(([, ref]) => ref);
      // A new line where another file starts, but not where a clip was only cut.
      found.forEach(([word, ref], i) => { if (!i || found[i - 1][1].asset !== ref.asset || word.a - found[i - 1][0].b > 1.5) word.n = 1; });
      return found.length ? { language, words: found.map(([word]) => word) } : null;
    }
    const inside = () => [...tracks];
    const end = () => Math.max(0, ...app.project.tracks.filter((track) => tracks.has(track.id)).flatMap((track) => track.clips.map(M.clipEnd))) / RATE;
    // Four milliseconds of fade where two clips now meet, so the cut does not click.
    const soften = (project, at) => project.tracks.filter((track) => tracks.has(track.id)).forEach((track) => track.clips.forEach((clip) => { const short = Math.min(192, clip.length >> 1); if (Math.abs(clip.start - at) < 3 && !clip.fadeIn) clip.fadeIn = short; if (Math.abs(M.clipEnd(clip) - at) < 3 && !clip.fadeOut) clip.fadeOut = short; }));
    const seconds = (value) => { const text = M.formatTime(value); return text.replace(/\.\d+$/, ''); };

    return {
      mode: 'studio', name, title: () => app.project.metadata.title || app.project.name,
      about() { if (tool === 'speech') return ''; const list = chosen(); const what = list.length === 1 ? 'Works on the selected clip' : `Works on ${list.length} clips`; return app.range ? `${what}, from ${seconds(app.range.from)} to ${seconds(app.range.to)}.` : `${what}.`; },
      begin() { if (app.ai.running || app.jobs.length) { app.message('Wait for the current task to finish, or cancel it.', 'info'); return false; } if (app.playing) app.run('play'); app.ai.running = tool; app.host.mark('studio'); app.refreshPanel(); return true; },
      end() { app.ai.running = null; app.ai.version += 1; app.host.mark(''); app.refreshPanel(); },
      save: () => app.saveNow(),
      audio: pieces, transcript,
      saveTranscript(piece, next) {
        const offset = piece.from / piece.sampleRate; const end = offset + piece.channels[0].length / piece.sampleRate;
        app.edit('Transcribe', (project) => { const asset = project.assets[piece.assetId]; if (!asset) return; const around = asset.transcript ? asset.transcript.words.filter((word) => word.b <= offset + 0.01 || word.a >= end - 0.01) : []; asset.transcript = { language: next.language, words: [...around, ...next.words.map((word) => ({ ...word, a: Math.round((word.a + offset) * 1000) / 1000, b: Math.round((word.b + offset) * 1000) / 1000 }))].sort((a, b) => a.a - b.a) }; });
      },
      retype(from, to, text) {
        const first = refs[from]; const last = refs[to - 1];
        if (!first || first.asset !== last.asset || last.i - first.i !== to - from - 1) { app.message('Correct the words of one clip at a time.', 'info'); return; }
        app.edit('Correct the transcript', (project) => { const own = project.assets[first.asset].transcript; own.words = T.retype(own.words, first.i, last.i + 1, text, own.language); });
      },
      cut(label, spans) {
        const list = T.merge(spans); if (!list.length) return false;
        return Boolean(app.edit(label, (project) => { let changed = 0; list.slice().reverse().forEach(([from, to]) => { changed += M.removeRange(project, inside(), from * RATE, to * RATE, true); }); let gone = 0; list.forEach(([from, to]) => { soften(project, Math.round((from - gone) * RATE)); gone += to - from; }); return changed; }));
      },
      copy(from, to) {
        const data = transcript(); const lifted = data && T.lift(data.words, from, to, end()); if (!lifted) return null;
        const clips = M.copyRange(app.project, inside(), Math.round(lifted.span[0] * RATE), Math.round(lifted.span[1] * RATE)); return clips && { ...lifted, clips };
      },
      paste(clip, at, move) {
        const data = transcript(); if (!data) return false;
        return Boolean(app.edit(move ? 'Move by text' : 'Paste by text', (project) => {
          let list = data.words; let index = at; let last = end(); const cutAt = clip.span[0];
          if (move) { M.removeRange(project, inside(), clip.span[0] * RATE, clip.span[1] * RATE, true); list = T.removeTime(list.filter((_, i) => i < move[0] || i >= move[1]), clip.span[0], clip.span[1]); if (at >= move[1]) index -= move[1] - move[0]; last -= clip.span[1] - clip.span[0]; }
          const time = Math.round(T.place(list, index, last) * RATE); const ids = M.paste(project, clip.clips, time, inside()[0], true);
          soften(project, time); soften(project, time + clip.clips.length); if (move) soften(project, Math.round(cutAt * RATE) + (cutAt * RATE >= time ? clip.clips.length : 0));
          return ids.length;
        }));
      },
      duration: () => end(),
      loudness(from, to) {
        let sum = 0; let count = 0;
        app.project.tracks.filter((track) => tracks.has(track.id)).forEach((track) => track.clips.forEach((clip) => {
          const buffer = app.bank.buffer(clip.assetId); if (!buffer || clip.muted || clip.reverse) return; const a = Math.max(clip.start, from * RATE); const b = Math.min(M.clipEnd(clip), to * RATE); if (b <= a) return; const rate = M.clipRate(clip); const scale = buffer.sampleRate / RATE; const data = buffer.getChannelData(0);
          for (let i = Math.floor((clip.offset + (a - clip.start) * rate) * scale), stop = Math.min(data.length, Math.floor((clip.offset + (b - clip.start) * rate) * scale)); i < stop; i += 4) { sum += data[i] ** 2; count++; }
        }));
        return count ? 10 * Math.log10(sum / count + 1e-12) : -120;
      },
      undo: () => app.run('undo'), redo: () => app.run('redo'), canUndo: () => app.history.past.length > 0, canRedo: () => app.history.future.length > 0,
      drive: app.host.hasDrive, readyFor: (place) => app.host.readyFor(place), deliver: (...args) => app.host.deliver(...args),
      seek: (time) => app.seek(Math.round(time * RATE)), play() { if (!app.playing) app.run('play'); }, pause() { if (app.playing) app.run('play'); }, playing: () => Boolean(app.playing), time: () => app.position() / RATE,
      heard: (words) => words,
      video(captions, shape) { return root.StudioExport.run(app, { scope: 'all', format: 'mp4', sampleRate: '48000', bitDepth: '16', bitrate: '192', channels: '2', loudness: '0', master: true, shape, captions, name: name() }).catch((error) => { if (error.cancelled) app.message('Export cancelled.', 'info', 2500); else app.fail(error, 'Export failed.'); }); },
      colors: () => app.host.colors(),
      noteSources: () => pieces().map((piece) => ({ id: piece.clip, label: piece.name, name: piece.name, own: true, audio: () => piece })),
      tempo: () => app.project.bpm, beats: () => app.project.beatsPerBar || 4,
      places: () => [['track', 'Add to the timeline']],
      async addSpeech(sound, place, title) {
        const channels = await app.host.ai.lab.resample(sound.channels, sound.sampleRate, RATE); const at = Math.round(app.position()); const buffer = this.toBuffer({ channels, sampleRate: RATE });
        const ids = app.edit('Add narration', (project) => { const asset = app.addAsset(buffer, { name: title, kind: 'recording' }); const track = app.freeTrack(project, root.AudioEditorI18n.t('Narration'), at, asset.frames); const clip = M.createClip(asset, at); track.clips.push(clip); M.sortClips(track); return [clip.id]; });
        app.selectClips(ids || []); return Boolean(ids);
      },
      apply(label, results) {
        const made = results.map(({ piece, channels }) => ({ piece, buffer: this.toBuffer({ channels, sampleRate: piece.sampleRate }) }));
        const ids = app.edit(label, (project) => made.map(({ piece, buffer }) => {
          let found = M.find(project, piece.clip); if (!found) return null; const { track } = found;
          // Only the selected time: the clip is split around it.
          if (piece.span[0] > found.clip.start) { const [right] = M.split(project, piece.span[0], [found.clip.id]); found = M.find(project, right) || found; }
          if (piece.span[1] < M.clipEnd(found.clip)) M.split(project, piece.span[1], [found.clip.id]);
          const { clip } = found; const old = project.assets[clip.assetId]; const start = piece.from / piece.sampleRate * RATE; const asset = app.addAsset(buffer, { name: `${piece.name} (${root.AudioEditorI18n.t(label === 'Remove echo' ? 'no echo' : 'new highs')})`, kind: 'bounce' });
          if (old && old.transcript) asset.transcript = { language: old.transcript.language, words: old.transcript.words.map((word) => ({ ...word, a: word.a - start / RATE, b: word.b - start / RATE })).filter((word) => word.a >= -0.05 && word.b <= asset.frames / RATE + 0.05).map((word) => ({ ...word, a: Math.max(0, word.a) })) };
          clip.assetId = asset.id; clip.offset = Math.max(0, clip.offset - start); clip.length = Math.min(clip.length, Math.max(1, Math.floor((asset.frames - clip.offset) / M.clipRate(clip)))); M.sortClips(track); return clip.id;
        }).filter(Boolean));
        app.selectClips(ids || []); app.message('Done. Undo brings the original back.', 'success');
      },
      toBuffer({ channels, sampleRate }) { const buffer = (app.engine.ctx || app.decoder()).createBuffer(channels.length, channels[0].length, sampleRate); channels.forEach((channel, c) => buffer.copyToChannel(channel, c)); return buffer; },
      download: (blob, file) => app.host.download(blob, file),
    };
  }

  root.StudioLab = { stage };
})(window);
