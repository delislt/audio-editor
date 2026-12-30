'use strict';

// Everything around the Whisper model: the picture of the sound it reads, the
// rules for writing text with times, and finding when each word was said.
// Runs inside ai-worker.js and in Node for the tests; it never touches the page.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorWhisper = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const RATE = 16000;
  const HOP = 160;
  const SIZE = 400;
  const MELS = 80;
  const FRAMES = 3000; // 30 seconds
  const WINDOW = RATE * 30;
  // Special tokens of every multilingual Whisper up to "medium".
  const EOT = 50257; const SOT = 50258; const TRANSCRIBE = 50359; const NO_SPEECH = 50362; const NO_TIMES = 50363; const TIME = 50364;
  const LANGUAGES = 'en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su'.split(' ');
  // Signs and notes that are not speech, as the model's authors list them.
  const SUPPRESS = [1, 2, 7, 8, 9, 10, 14, 25, 26, 27, 28, 29, 31, 58, 59, 60, 61, 62, 63, 90, 91, 92, 93, 359, 503, 522, 542, 873, 893, 902, 918, 922, 931, 1350, 1853, 1982, 2460, 2627, 3246, 3253, 3268, 3536, 3846, 3961, 4183, 4667, 6585, 6647, 7273, 9061, 9383, 10428, 10929, 11938, 12033, 12331, 12562, 13793, 14157, 14635, 15265, 15618, 16553, 16604, 18362, 18956, 20075, 21675, 22520, 26130, 26161, 26435, 28279, 29464, 31650, 32302, 32470, 36865, 42863, 47425, 49870, 50254, 50258, 50358, 50359, 50360, 50361, 50362];
  // Written without spaces between words.
  const NO_SPACES = new Set(['zh', 'ja', 'th', 'lo', 'my']);

  // ---------------- Sound to picture ----------------
  function melFilters() {
    const toMel = (f) => (f < 1000 ? f * 3 / 200 : 15 + Math.log(f / 1000) * 27 / Math.log(6.4));
    const toHz = (m) => (m < 15 ? m * 200 / 3 : 1000 * Math.exp((m - 15) * Math.log(6.4) / 27));
    const top = toMel(RATE / 2);
    const edges = Array.from({ length: MELS + 2 }, (_, i) => toHz(top * i / (MELS + 1)));
    return Array.from({ length: MELS }, (_, m) => {
      const [low, mid, high] = edges.slice(m, m + 3);
      const weights = [];
      for (let bin = 0; bin <= SIZE / 2; bin++) {
        const f = bin * RATE / SIZE;
        const weight = Math.max(0, Math.min((f - low) / (mid - low), (high - f) / (high - mid))) * 2 / (high - low);
        if (weight > 0) weights.push([bin, weight]);
      }
      return weights;
    });
  }
  let tables = null;
  function prepare() {
    if (tables) return tables;
    const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE));
    const cos = Float64Array.from({ length: SIZE }, (_, i) => Math.cos(2 * Math.PI * i / SIZE));
    const sin = Float64Array.from({ length: SIZE }, (_, i) => Math.sin(2 * Math.PI * i / SIZE));
    tables = { window, cos, sin, filters: melFilters() };
    return tables;
  }

  // 30 seconds from `start` as the 80 x 3000 numbers the model expects.
  function logMel(audio, start) {
    const { window, cos, sin, filters } = prepare();
    const picture = new Float32Array(MELS * FRAMES);
    const even = new Float64Array(SIZE / 2 + 1); const odd = new Float64Array(SIZE / 2 + 1);
    const power = new Float64Array(SIZE / 2 + 1);
    const end = Math.min(audio.length, start + WINDOW);
    // Mirrored at the very start, silence after the end.
    const at = (i) => { const n = i < 0 ? -i : i; return start + n < end ? audio[start + n] : 0; };
    let top = -Infinity;
    for (let frame = 0; frame < FRAMES; frame++) {
      const first = frame * HOP - SIZE / 2;
      if (start + first >= end) { for (let m = 0; m < MELS; m++) picture[m * FRAMES + frame] = -10; top = Math.max(top, -10); continue; }
      // x[n] and x[N-n] share their cosines and sines: half the work.
      even[0] = at(first) * window[0]; odd[0] = 0;
      for (let n = 1; n < SIZE / 2; n++) { const a = at(first + n) * window[n]; const b = at(first + SIZE - n) * window[SIZE - n]; even[n] = a + b; odd[n] = a - b; }
      even[SIZE / 2] = at(first + SIZE / 2) * window[SIZE / 2]; odd[SIZE / 2] = 0;
      for (let bin = 0; bin <= SIZE / 2; bin++) {
        let re = 0; let im = 0; let turn = 0;
        for (let n = 0; n <= SIZE / 2; n++) { re += even[n] * cos[turn]; im += odd[n] * sin[turn]; turn += bin; if (turn >= SIZE) turn -= SIZE; }
        power[bin] = re * re + im * im;
      }
      for (let m = 0; m < MELS; m++) {
        let sum = 0;
        const weights = filters[m];
        for (let k = 0; k < weights.length; k++) sum += power[weights[k][0]] * weights[k][1];
        const value = Math.log10(Math.max(1e-10, sum));
        picture[m * FRAMES + frame] = value;
        if (value > top) top = value;
      }
    }
    for (let i = 0; i < picture.length; i++) picture[i] = (Math.max(picture[i], top - 8) + 4) / 4;
    return picture;
  }

  // ---------------- Tokens to text ----------------
  // The vocabulary writes bytes as printable letters; this is the way back.
  function reader(vocabulary) {
    const bytes = new Map();
    let extra = 0;
    for (let b = 0; b < 256; b++) {
      const plain = (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174;
      bytes.set(String.fromCodePoint(plain ? b : 256 + extra++), b);
    }
    const words = [];
    Object.entries(vocabulary).forEach(([text, id]) => { words[id] = text; });
    const bytesOf = (ids) => { const out = []; ids.forEach((id) => { if (id < EOT) for (const letter of words[id] || '') out.push(bytes.get(letter)); }); return Uint8Array.from(out); };
    const decode = (ids) => new TextDecoder().decode(bytesOf(ids));
    return { decode, bytesOf };
  }

  // Groups tokens into words: [{ text, from, to }] over the token list.
  function toWords(ids, text, language) {
    // Whole letters first: one letter can take several tokens.
    const units = [];
    let from = 0;
    for (let i = 0; i < ids.length; i++) {
      const piece = text.decode(ids.slice(from, i + 1));
      if (piece.includes('\uFFFD') && i < ids.length - 1) continue;
      units.push({ text: piece, from, to: i + 1 });
      from = i + 1;
    }
    const words = [];
    units.forEach((unit) => {
      const last = words[words.length - 1];
      const bare = unit.text.trim();
      const mark = bare && /^[\p{P}\p{S}]+$/u.test(bare);
      const opens = /^[\s]*["'\u201C\u00BF\u00A1([{\u2018-]+$/.test(unit.text);
      const fresh = !last || (NO_SPACES.has(language) ? !mark : /^\s/.test(unit.text) && !(mark && !opens)) || !last.text.trim();
      if (last && (!fresh || last.opens)) { last.text += unit.text; last.to = unit.to; last.opens = last.opens && opens; } else words.push({ ...unit, opens });
    });
    return words.filter((word) => word.text.trim()).map(({ text: words_, from: a, to: b }) => ({ text: words_, from: a, to: b }));
  }

  // ---------------- When each token was said ----------------
  // `rows` is what the model looked at while writing each token: one array of
  // `heads` x `frames` numbers for each token, 20 ms a frame. The best path
  // through them, always forward, gives each token its first frame.
  function align(rows, heads, frames) {
    const tokens = rows.length;
    if (!tokens || !frames) return [];
    const total = new Float32Array(tokens * frames);
    const line = new Float32Array(frames);
    const near = new Float32Array(7);
    for (let h = 0; h < heads; h++) {
      const smooth = new Float32Array(tokens * frames);
      for (let t = 0; t < tokens; t++) {
        const row = rows[t];
        for (let f = 0; f < frames; f++) line[f] = row[h * (row.length / heads) + f];
        for (let f = 0; f < frames; f++) {
          for (let k = -3; k <= 3; k++) { let i = f + k; if (i < 0) i = -i; if (i >= frames) i = Math.max(0, 2 * frames - 2 - i); near[k + 3] = line[i]; }
          near.sort();
          smooth[t * frames + f] = near[3];
        }
      }
      for (let f = 0; f < frames; f++) {
        let mean = 0; for (let t = 0; t < tokens; t++) mean += smooth[t * frames + f]; mean /= tokens;
        let spread = 0; for (let t = 0; t < tokens; t++) spread += (smooth[t * frames + f] - mean) ** 2;
        spread = Math.sqrt(spread / Math.max(1, tokens - 1)) || 1;
        for (let t = 0; t < tokens; t++) total[t * frames + f] += (smooth[t * frames + f] - mean) / spread / heads;
      }
    }
    // Dynamic time warping over the opposite of the attention.
    const steps = new Uint8Array(tokens * frames);
    let previous = new Float64Array(frames + 1).fill(Infinity); previous[0] = 0;
    for (let t = 0; t < tokens; t++) {
      const current = new Float64Array(frames + 1).fill(Infinity);
      for (let f = 0; f < frames; f++) {
        const both = previous[f]; const down = previous[f + 1]; const along = current[f];
        let best = both; let step = 0;
        if (down < best) { best = down; step = 1; }
        if (along < best) { best = along; step = 2; }
        current[f + 1] = best - total[t * frames + f];
        steps[t * frames + f] = step;
      }
      previous = current;
      if (t === 0) previous[0] = Infinity;
    }
    const starts = new Array(tokens).fill(0);
    let t = tokens - 1; let f = frames - 1;
    while (t >= 0 && f >= 0) {
      starts[t] = f;
      const step = steps[t * frames + f];
      if (step === 0) { t--; f--; } else if (step === 1) t--; else f--;
    }
    return starts;
  }

  // The path tends to hand a pause to the word after it. Words are trimmed to
  // where there is sound, so cutting one does not cut the breath next to it.
  // When a word's span holds a pause, only the side closest to its length is its.
  function tighten(words, audio) {
    const step = RATE / 100;
    const level = (from) => { let sum = 0; const a = Math.max(0, Math.round(from)); for (let i = a; i < a + step && i < audio.length; i++) sum += audio[i] * audio[i]; return Math.sqrt(sum / step); };
    words.forEach((word, index) => {
      const first = Math.floor(word.start * 100); const last = Math.max(first + 1, Math.ceil(word.end * 100));
      const levels = []; for (let i = first; i < last; i++) levels.push(level(i * step));
      const loud = Math.max(...levels) * 0.08;
      let a = 0; let b = levels.length;
      let gap = [0, 0]; for (let i = 0, from = -1; i <= levels.length; i++) { if (i < levels.length && levels[i] < loud) { if (from < 0) from = i; } else { if (from > 0 && i < levels.length && i - from > gap[1] - gap[0]) gap = [from, i]; from = -1; } }
      if (gap[1] - gap[0] >= 14) {
        const usual = 10 + 6.5 * word.text.trim().length; const next = words[index + 1];
        const joined = next && next.start * 100 <= last + 2;
        if (!joined || Math.abs(gap[0] - usual) <= Math.abs(levels.length - gap[1] - usual)) { [b] = gap; if (joined) next.start = (first + gap[1]) / 100; } else [, a] = gap;
      }
      while (a < b - 8 && levels[a] < loud) a++;
      while (b > a + 8 && levels[b - 1] < loud) b--;
      word.start = Math.max(index ? words[index - 1].end : 0, (first + Math.max(0, a - 2)) / 100);
      word.end = Math.max(word.start + 0.02, Math.min((first + Math.min(levels.length, b + 3)) / 100, last / 100));
    });
    return words;
  }

  // ---------------- Writing ----------------
  function random(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function logSum(values, from, to) { let top = -Infinity; for (let i = from; i < to; i++) if (values[i] > top) top = values[i]; if (top === -Infinity) return top; let sum = 0; for (let i = from; i < to; i++) if (values[i] > top - 30) sum += Math.exp(values[i] - top); return top + Math.log(sum); }

  // OpenAI's rules for times: they come in pairs, never go back, and win when
  // together they are likelier than any word.
  function rule(logits, written, suppressed) {
    suppressed.forEach((id) => { logits[id] = -Infinity; });
    logits[NO_TIMES] = -Infinity;
    for (let id = EOT + 1; id < TIME; id++) logits[id] = -Infinity;
    const last = written[written.length - 1]; const before = written[written.length - 2];
    if (!written.length) { logits.fill(-Infinity, 0, TIME); logits.fill(-Infinity, TIME + 51); return; }
    if (last >= TIME) { if (before === undefined || before >= TIME) logits.fill(-Infinity, TIME); else logits.fill(-Infinity, 0, EOT); }
    let latest = -1; for (let i = written.length - 1; i >= 0 && latest < 0; i--) if (written[i] >= TIME) latest = written[i];
    if (latest >= 0) logits.fill(-Infinity, TIME, last >= TIME && !(before === undefined || before >= TIME) ? latest : latest + 1);
    let word = -Infinity; for (let id = 0; id < TIME; id++) if (logits[id] > word) word = logits[id];
    if (logSum(logits, TIME, logits.length) > word) logits.fill(-Infinity, 0, TIME);
  }

  // A model stuck in a loop repeats itself; good text does not.
  function repeats(ids) {
    const text = ids.filter((id) => id < EOT);
    if (text.length < 24) return false;
    const seen = new Set(); for (let i = 0; i + 3 <= text.length; i++) seen.add(text.slice(i, i + 3).join());
    return seen.size < text.length * 0.42;
  }

  // engine: { encode(mel) -> state, step(state, ids) -> { logits, attention }, free(state) }
  //   `logits` has one row for each id given; `attention` the last id's row,
  //   heads x 1500, from the heads that follow the voice.
  // options: { language ('' to find it), text (from reader), heads, begin, suppress, onProgress, onWindow }
  async function transcribe(audio, engine, options) {
    const { text, heads, onProgress } = options;
    const suppress = options.suppress || []; const begin = options.begin || [220, EOT];
    let { language } = options; let sure = 1;
    const segments = [];
    let seek = 0;
    const seconds = audio.length / RATE;
    while (seek < audio.length - RATE * 0.1) {
      const length = Math.min(WINDOW, audio.length - seek);
      let loudest = 0; for (let i = seek; i < seek + length; i += 7) loudest = Math.max(loudest, Math.abs(audio[i]));
      if (loudest < 0.0008) { seek += length; if (onProgress) onProgress(Math.min(seek / RATE, seconds), seconds, ''); continue; }
      const state = await engine.encode(logMel(audio, seek));
      try {
        if (!language) {
          const { logits } = await engine.step(await engine.fork(state), [SOT]);
          let best = 0; LANGUAGES.forEach((_, i) => { if (logits[SOT + 1 + i] > logits[SOT + 1 + best]) best = i; });
          sure = Math.exp(logits[SOT + 1 + best] - logSum(logits, SOT + 1, SOT + 1 + LANGUAGES.length));
          language = LANGUAGES[best];
        }
        const prompt = [SOT, SOT + 1 + LANGUAGES.indexOf(language), TRANSCRIBE];
        let result = null;
        for (const heat of [0, 0.4, 0.8]) { result = await write(engine, await engine.fork(state), prompt, { heat, suppress, begin, length }); if (!result.stuck && !(result.average < -1 && result.silence < 0.6)) break; }
        const { ids, rows, silence, average } = result;
        if (silence > 0.6 && average < -1) { seek += length; continue; }
        // Whole sentences only: what was cut at the end is heard again.
        const marks = []; ids.forEach((id, i) => { if (id >= TIME) marks.push(i); });
        const pairs = marks.filter((at) => at > 0 && ids[at - 1] >= TIME);
        const single = ids.length > 1 && ids[ids.length - 1] >= TIME && ids[ids.length - 2] < TIME;
        let used = ids.length; let forward = length;
        if (pairs.length && !single && seek + length < audio.length) { const at = pairs[pairs.length - 1]; used = at; forward = Math.round((ids[at - 1] - TIME) * 0.02 * RATE); }
        if (forward < RATE * 0.5) forward = length;
        const kept = []; for (let i = 0; i < used; i++) if (ids[i] < EOT) kept.push(i);
        if (kept.length) {
          const frames = Math.max(1, Math.min(1500, Math.ceil(length / RATE * 50)));
          const closing = used < rows.length ? [rows[used]] : [];
          const starts = align([...kept.map((i) => rows[i]), ...closing], heads, frames);
          const end = closing.length ? starts[kept.length] : frames;
          const words = toWords(kept.map((i) => ids[i]), text, language).map((word) => ({ text: word.text, start: seek / RATE + starts[word.from] * 0.02, end: seek / RATE + (word.to < kept.length ? starts[word.to] : Math.max(end, starts[word.from] + 1)) * 0.02 }));
          tighten(words, audio);
          // Where the model itself began a new sentence.
          let start = 0; const breaks = new Set(); kept.forEach((i, k) => { if (k && ids[i - 1] >= TIME) breaks.add(k); });
          const grouped = toWords(kept.map((i) => ids[i]), text, language);
          words.forEach((word, i) => { if (i && breaks.has(grouped[i].from)) { segments.push(words.slice(start, i)); start = i; } });
          segments.push(words.slice(start));
        }
        seek += forward;
      } finally { await engine.free(state); }
      const latest = segments.length ? segments[segments.length - 1].map((word) => word.text).join('').trim() : '';
      if (onProgress) onProgress(Math.min(seek / RATE, seconds), seconds, latest);
    }
    return { language: language || 'en', sure, segments: segments.filter((words) => words.length) };
  }

  async function write(engine, state, prompt, { heat, suppress, begin, length }) {
    const ids = []; const rows = [];
    const chance = random(7 + heat * 100);
    let total = 0; let silence = 0; let stuck = false;
    const most = TIME + Math.ceil(length / RATE / 0.02);
    let next = prompt;
    try {
      while (ids.length < 224) {
        const { logits: all, attention } = await engine.step(state, next);
        const size = all.length / next.length;
        if (next === prompt) { const first = all.subarray(0, size); silence = Math.exp(first[NO_SPEECH] - logSum(first, 0, size)); }
        const logits = all.slice(all.length - size);
        rule(logits, ids, ids.length ? suppress : [...suppress, ...begin]);
        if (most + 1 < logits.length) logits.fill(-Infinity, most + 1);
        const sum = logSum(logits, 0, size);
        let choice = 0;
        if (!heat) { for (let i = 1; i < size; i++) if (logits[i] > logits[choice]) choice = i; } else {
          let top = -Infinity; for (let i = 0; i < size; i++) if (logits[i] > top) top = logits[i];
          let mass = 0; for (let i = 0; i < size; i++) mass += logits[i] > top - 20 ? Math.exp((logits[i] - top) / heat) : 0;
          let left = chance() * mass; for (let i = 0; i < size; i++) { if (logits[i] <= top - 20) continue; left -= Math.exp((logits[i] - top) / heat); choice = i; if (left <= 0) break; }
        }
        total += logits[choice] - sum;
        rows.push(attention);
        if (choice === EOT) break;
        ids.push(choice);
        if (ids.length % 24 === 0 && repeats(ids)) { stuck = true; break; }
        next = [choice];
      }
    } finally { await engine.free(state); }
    return { ids, rows, silence, average: total / (ids.length + 1), stuck: stuck || repeats(ids) };
  }

  return { RATE, MELS, FRAMES, SUPPRESS, EOT, SOT, TIME, LANGUAGES, NO_SPACES, logMel, reader, toWords, align, tighten, rule, repeats, transcribe };
});
