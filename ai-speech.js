'use strict';

// Text to speech sounds, for the Kokoro voice model: reads numbers out, splits
// long text, and turns words into the phonetic letters the model was trained on.
// Portuguese follows spelling rules written for this project; English looks
// words up in Misaki's dictionary (downloaded with the voices) and falls back
// to rules. Runs inside ai-worker.js and in Node for the tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorSpeech = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const RATE = 24000;
  const MOST = 480; // sounds in one go; the model stops at 510
  // The model's own alphabet.
  const VOCAB = { ';': 1, ':': 2, ',': 3, '.': 4, '!': 5, '?': 6, '\u2014': 9, '\u2026': 10, '"': 11, '(': 12, ')': 13, '\u201C': 14, '\u201D': 15, ' ': 16, '\u0303': 17, '\u02A3': 18, '\u02A5': 19, '\u02A6': 20, '\u02A8': 21, '\u1D5D': 22, '\uAB67': 23, A: 24, I: 25, O: 31, Q: 33, S: 35, T: 36, W: 39, Y: 41, '\u1D4A': 42, a: 43, b: 44, c: 45, d: 46, e: 47, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, o: 57, p: 58, q: 59, r: 60, s: 61, t: 62, u: 63, v: 64, w: 65, x: 66, y: 67, z: 68, '\u0251': 69, '\u0250': 70, '\u0252': 71, '\u00E6': 72, '\u03B2': 75, '\u0254': 76, '\u0255': 77, '\u00E7': 78, '\u0256': 80, '\u00F0': 81, '\u02A4': 82, '\u0259': 83, '\u025A': 85, '\u025B': 86, '\u025C': 87, '\u025F': 90, '\u0261': 92, '\u0265': 99, '\u0268': 101, '\u026A': 102, '\u029D': 103, '\u026F': 110, '\u0270': 111, '\u014B': 112, '\u0273': 113, '\u0272': 114, '\u0274': 115, '\u00F8': 116, '\u0278': 118, '\u03B8': 119, '\u0153': 120, '\u0279': 123, '\u027E': 125, '\u027B': 126, '\u0281': 128, '\u027D': 129, '\u0282': 130, '\u0283': 131, '\u0288': 132, '\u02A7': 133, '\u028A': 135, '\u028B': 136, '\u028C': 138, '\u0263': 139, '\u0264': 140, '\u03C7': 142, '\u028E': 143, '\u0292': 147, '\u0294': 148, '\u02C8': 156, '\u02CC': 157, '\u02D0': 158, '\u02B0': 162, '\u02B2': 164, '\u2193': 169, '\u2192': 171, '\u2197': 172, '\u2198': 173, '\u1D7B': 177 };

  // ---------------- Portuguese ----------------
  // Words whose stressed "e" or "o" is open without an accent saying so, by
  // ending: the longest one that fits decides. A "-" in front asks for the
  // whole word, and "0" after the word means closed.
  const PT_OPEN = '-abortos0 -acertos0 -acesse -adepto -adora -afora -agora -alameda0 -alegra -alegres -alepo -alexa -alferes -alteram -alviverde0 -amarelos -amuleto0 -anchieta0 -andrea -andressa0 -anexa -angeles -anhanguera0 -antonieta0 -apego -apoiam -apoie -apollo0 -arredores -arroz0 -arvore0 -aurora -avesso0 -bangladesh -banquete0 -barcelos -barreto0 -barretos0 -bebes -belos -besta0 -bestas0 -bezerra0 -bilhete0 -bilhetes0 -blogs -boca0 -bocas0 -bochecha0 -bochechas0 -boleto0 -bolo0 -bolos0 -boneco -bonecos -borba -borboletas0 -bordas -bordo -borges -borja -botafogo -boteco -boxe -boxes -brejo -cabelo0 -caboclo0 -cacete0 -cadete0 -cadetes0 -caleb -camboja -camelo0 -camera0 -cameras0 -camiseta0 -camisetas0 -caneta0 -canhoto0 -capacete0 -capacetes0 -caracteres -careta0 -carrego -carreta0 -carro\u00E7a -castelos -cebola0 -cebolas0 -cedro -cego -cegos -celso -cera0 -cercam0 -cerro -cervo -cesta0 -cestas0 -cesto0 -chanceler -charlotte0 -chefe -chefes -chega0 -chegam0 -chegue0 -cheguem0 -chinelos -chupeta0 -clero -cloreto0 -cofres -cogumelos -coleta -colete0 -coletes0 -come\u00E7a -come\u00E7am -comores -complexa -complexas -compre0 -comprem0 -conceda0 -concertos0 -concordo -considero -consoles -controlam -copa -copas -copo -copos -cora -cordas -corja -cornos -coro0 -corolla0 -corpos -corto -corvos -cosa0 -cosme -cosmo -cosmos -cotovelo0 -co\u00E7a -creches -credo -debra0 -deco -dele0 -der -deram -desejem0 -despreza -desprezo -deste0 -destes0 -destro\u00E7os -deusa0 -deusas0 -deva0 -dez -dialogo -discordo -dizerem0 -doc -doce0 -doces0 -doem0 -dogma -dogmas -dogs -dora -dormem -doses -duelos -dueto0 -dumbledore0 -echo -eco -ecos -edna -efe -ego -elba -ele0 -elfo -elfos -elza -encerram -enem0 -engloba -enterro -entrego -envelopes -envolta0 -enxaqueca0 -enxofre0 -erga0 -es -esc -escolherem0 -escova0 -escroto0 -esfor\u00E7a -esgoto0 -esgotos0 -espectros -espero -espessa0 -espesso0 -esposa0 -esposas0 -esqueleto0 -esqueletos0 -esquerda0 -este0 -ester -estes0 -estrela0 -estrelas0 -eta0 -etiquetas0 -europa -evangelho -evangelhos -evo -excepto -exploda0 -facetas0 -fantoches -farofa -fecham -fecho -ferro -ferros -fezes -fields -fizer -fizeram -fizermos -flo0 -foco -foguete0 -foguetes0 -folheto0 -folhetos0 -fonseca0 -fora -forbes -forca0 -forem0 -fosse0 -fossem0 -fosso0 -frodo -gabinete0 -gabinetes0 -garota0 -garotas0 -garoto0 -garotos0 -gaveta0 -gavetas0 -gazeta0 -gelo0 -georges -geram -gesso0 -goles -golpes -gorda0 -gostos0 -gota0 -gotas0 -governo0 -governos0 -goza -gozam -gozo -greco -grega0 -gregas0 -grelha -grosso0 -gueto0 -haroldo -hehe0 -hehehe0 -hera0 -here0 -herrera0 -hidrocarbonetos0 -homero -houver -houveram -ibero -ibirapuera0 -impe\u00E7a -importo -incomodo -incorpora -informem -integra -interesse0 -interrompe0 -inveja -janete0 -jovens -julieta0 -juliette0 -lagosta0 -leda0 -left -lego -lembrete0 -leo -lerem0 -levam -levo -lideres -logo -loja -lojas -lopes -lutero -maior -maiores -major -maleta0 -mariposa0 -meireles -meirelles -melhor -melhores -menor -merdas -mero -meros -metam0 -metas0 -meto0 -metros -mexe -mister -modelo0 -modo -modos -moedas -moles -molho -molhos -mor -mores -morresse0 -moses -mostram -mova0 -mulher -mulheres -nego -nele0 -nero -nesse0 -neutro0 -nietzsche0 -nobres -notre0 -nuevo -observam -observo -obsoleto0 -obtiver -oca0 -off -olha -olham -olhas -olho -olhos -ora -ordens -ortodoxa -oslo0 -osso0 -outrora -palermo -palestras -paleta0 -panfleto0 -panfletos0 -paola0 -paolo0 -paralelos -parede0 -paredes0 -pedra -pedras -pego -pegos -peixoto0 -pela0 -pelas0 -peles -pelo0 -penetra -percam0 -percebes -perda0 -perderem0 -perdoem0 -peres -periodo -pero -pesa -pesadelo0 -pesca -petra -pe\u00E7a -pe\u00E7am -pe\u00E7as -pe\u00E7o -phelps -pierce0 -pilotos0 -pior -piora -piores -planeta0 -pobres -poco -poderem0 -podre0 -porcos -porem0 -pormenor -porque0 -porsche0 -pose0 -posses -po\u00E7os -prego -pregos -premiere0 -preta0 -pretas0 -preto0 -pretos0 -preza -primera0 -problem0 -prof -prometo0 -protegerem0 -puder -puderam -pudermos -pudesse -pueblo0 -punheta0 -qaeda0 -quarteto0 -quebro -quedas -queres -quero -quiosque0 -quiosques0 -quiseres -quisermos -raposa0 -recebesse0 -recordo -rede0 -redes0 -redor -refor\u00E7a -rego -regra -regras -remova0 -revelam -reza -reze -rezo -rodas -rojas -rojo -rolam -rompe0 -roosevelt -rose0 -rostos0 -roxo0 -ro\u00E7a -saberem0 -sabonete0 -salvatore0 -sarajevo -secas0 -seda0 -sede0 -self -selo0 -sera0 -serem0 -servo -servos -severo -severos -sexta0 -sextas0 -sincero -sinceros -sobe -sobre0 -socos0 -sogra -soja -sombra0 -sombras0 -sonoras -sopra -sopro -soro0 -sorvete0 -sorvetes0 -sos0 -sossego -souber -souberam -sueco -suecos -suor -suporto -talheres -tapete0 -tapetes0 -tarefa -tarefas -teles -telles -tempero -tera0 -terapeutas0 -teses -tesla0 -test -tetas0 -tetra -theo -theodore0 -there0 -tijolo0 -tiver -toco -toda0 -tola0 -tolo0 -tolos0 -topa -topo -tora -tornozelo0 -treta0 -tretas0 -troco -tropa -tropas -trouxer -trouxeram -tro\u00E7o -uefa -vanessa0 -vasconcelos -velha -velhas -velho -velhos -verba -verbas -verbo -verbos -verde0 -verdes0 -verem0 -vevo -vieram -viverem0 -volto -zebra0 -zero -zeros anetas0 apeuta0 azerem0 bora bra bram bras ca cam ce cellos cerem0 ces cesse0 ceta0 cha chas cto da dam de des desse0 dge0 ebe eberem0 ecas eem0 el elma em enores era eras erca0 erno ernos erra esa0 esas0 esos0 esto et eto evesse0 ex for\u00E7os ga gam gas ge gram he hora horas ia ias ideram ier iveres la las ld le lmo lo loco lora ls lverem0 mem0 meta0 mora mostras nderem0 niores nora ocas ocos og ogos ol oleta0 olos op oram oro oros orto0 oss0 oto ovos ox oz ozes pe peram quer re rerem0 reva0 rma rmam rmas rme rmes rna rnam rnas rne rovam rras rso rto r\u00E7am sa sam sas sca0 se ser seram sos ss sso stra ta tam tas te terem0 tes teve0 textos0 tiveram tivermos tos tres tro tta0 ue uele0 ues ueta0 va vas ve ves xo xos \u00F5em0';
  const PT_SPECIAL = { e: 'i', se: 'sy', me: 'my', te: 't^\u0283y', de: 'd^\u0292y', lhe: 'ljy', que: 'ky', um: 'u\u0303\u014B', uma: '\u02CCum\u00E6', da: 'd\u00E6', das: 'd\u00E6s', na: 'n\u00E6', nas: 'n\u00E6s', por: 'por', como: 'k\u02CCom\u028A', para: 'p\u02CCa\u027E\u00E6', pra: 'pr\u00E6', do: 'd\u028A', no: 'n\u028A', dos: 'd\u028As', nos: 'n\u028As', o: '\u028A', os: '\u028As', com: 'ko\u014B', 'n\u00E3o': 'n\u02C8\u0250\u0303^\u028A\u0303', 'h\u00E1': '\u02C8a', muito: 'm\u02C8u^\u026A\u014Bt\u028A', muita: 'm\u02C8u^\u026A\u014Bt\u00E6', muitos: 'm\u02C8u^\u026A\u014Bt\u028As', muitas: 'm\u02C8u^\u026A\u014Bt\u00E6s' };
  const VOWEL = /[aeiou\u00E1\u00E0\u00E2\u00E3\u00E9\u00EA\u00ED\u00F3\u00F4\u00F5\u00FA\u00FC]/;
  const PLAIN = { '\u00E1': 'a', '\u00E0': 'a', '\u00E2': 'a', '\u00E3': 'a', '\u00E9': 'e', '\u00EA': 'e', '\u00ED': 'i', '\u00F3': 'o', '\u00F4': 'o', '\u00F5': 'o', '\u00FA': 'u', '\u00FC': 'u' };

  function openEnding(word) {
    if (!openEnding.map) { openEnding.map = new Map(PT_OPEN.split(' ').filter(Boolean).map((item) => { const closed = item.endsWith('0'); return [closed ? item.slice(0, -1) : item, !closed]; })); }
    const { map } = openEnding;
    if (map.has(`-${word}`)) return map.get(`-${word}`);
    for (let i = 0; i < word.length; i++) if (map.has(word.slice(i))) return map.get(word.slice(i));
    return false;
  }

  function portuguese(word) {
    if (Object.prototype.hasOwnProperty.call(PT_SPECIAL, word)) return PT_SPECIAL[word];
    // "qu" and "gu" that are heard in full.
    if (/(?:freq|cinq|eloq|delinq|conseq|subseq)u[e\u00EA]n|sequ\u00EAn|sequen|tranqu[i\u00ED]|l[i\u00ED]quid|equid|antigui|bilingu|lingu[i\u00ED][s\u00E7]|ag\u00FC?u[e\u00EA]n/.test(word)) word = word.replace(/([qg])u(?=[e\u00EA\u00EDi])/, '$1\u00FC');
    // Vowels that form syllables, with the glides around them.
    const at = (i) => word[i] || '';
    const isVowel = (i) => VOWEL.test(at(i));
    const nuclei = [];
    for (let i = 0; i < word.length; i++) {
      if (!isVowel(i)) continue;
      // "qu" and "gu" before e, i: silent; before a, o: a glide.
      if (at(i) === 'u' && (at(i - 1) === 'q' || at(i - 1) === 'g') && isVowel(i + 1)) continue;
      if (at(i) === '\u00FC') continue;
      const nucleus = { from: i, to: i + 1, glide: '' };
      const next = at(i + 1);
      const own = at(i);
      if ((own === '\u00E3' && (next === 'o' || next === 'e')) || (own === '\u00F5' && next === 'e')) { nucleus.to = i + 2; nucleus.glide = next === 'o' ? '\u028A\u0303' : own === '\u00F5' ? 'j' : 'y'; } else if ((next === 'i' || next === 'u') && own !== '\u00ED' && own !== '\u00FA' && !(PLAIN[own] || own).includes(next) && !(own === 'u' && next === 'i' && false)) {
        const after = at(i + 2); const beyond = at(i + 3);
        const hiatus = (after === 'n' && beyond === 'h') || (next === 'i' && /[lmnrz]/.test(after) && (!beyond || !VOWEL.test(beyond)) && !(after === 'n' && !beyond)) || (next === 'u' && /[lmnrz]/.test(after) && !beyond) || (own === 'i' && next === 'u' && after && after !== 's') || (next === 'i' && after === 'u') || (/^reuni/.test(word) && i === 1) || /^(?:destru|constru|contribu)i[\u00E7dr]/.test(word.slice(0, i + 3)) && own === 'u' || (own === 'u' && next === 'i' && /[rnlz]/.test(after) && !VOWEL.test(beyond || ''));
        if (!hiatus) { nucleus.to = i + 2; nucleus.glide = next; }
      }
      nuclei.push(nucleus);
      i = nucleus.to - 1;
    }
    if (!nuclei.length) return spell(word);
    // Which one is stressed.
    let stressed = nuclei.findIndex(({ from }) => /[\u00E1\u00E2\u00E9\u00EA\u00ED\u00F3\u00F4\u00FA]/.test(at(from)));
    const marked = stressed >= 0;
    if (!marked) {
      const tilde = nuclei.findLastIndex(({ from }) => /[\u00E3\u00F5]/.test(at(from)));
      const weak = /(?:[aeo]s?|[ae]m|ens)$/.test(word) && !nuclei[nuclei.length - 1].glide;
      stressed = tilde >= 0 ? tilde : Math.max(0, nuclei.length - (weak ? 2 : 1));
    }
    // After an accent, a final "ia", "io", "ua" is one syllable.
    if (marked) { const last = nuclei[nuclei.length - 1]; const before = nuclei[nuclei.length - 2]; if (before && nuclei.length - 2 > stressed && before.to === last.from && !before.glide && /[iu]/.test(at(before.from))) before.semi = true; }
    let out = '';
    let n = 0;
    const count = nuclei.length;
    const end = word.length;
    const say = (index) => {
      const nucleus = nuclei[index]; const { from, to, glide } = nucleus; const letter = at(from); const base = PLAIN[letter] || letter;
      const strong = index === stressed; const final = index === count - 1 && index > stressed;
      if (nucleus.semi) return base === 'i' ? 'j' : /[dn]/.test(at(from - 1)) ? 'u' : 'w';
      if (strong && base === 'i' && !glide && /^o(?:s)?$/.test(word.slice(to)) && letter === 'i') { nucleus.to = to + 1; nuclei.length = index + 1; return '\u02C8i^\u028A'; }
      let mark = strong ? '\u02C8' : '';
      if (!strong && index < stressed && ((index === 0 && (stressed >= 2 || count >= 3)) || (index === 2 && stressed >= 4) || (index === 4 && stressed >= 6))) mark = '\u02CC';
      const next = at(to); const beyond = at(to + 1);
      const nasal = (next === 'm' || next === 'n') && !isVowel(to + 1) && !(next === 'n' && beyond === 'h');
      if (strong && base === 'a' && !glide && /^os?$/.test(word.slice(to))) { nucleus.to = to + 1; nuclei.length = index + 1; return '\u02C8a^\u028A'; }
      if (letter === '\u00E3' || letter === '\u00F5') return mark + (base === 'a' ? '\u0250\u0303' : 'o\u0303') + (glide === '\u028A\u0303' ? `^${glide}` : glide);
      if (glide) {
        if (base === 'o' && glide === 'u') return `${mark}ow`;
        const open = letter === '\u00E9' || (base === 'e' && glide === 'u' && false) ? '\u025B' : letter === '\u00F3' ? '\u0254' : base;
        return `${mark}${open}^${glide === 'i' ? '\u026A' : '\u028A'}`;
      }
      if (nasal) {
        const close = next === 'm' && /[bp]/.test(beyond) ? '' : '\u014B';
        if (base === 'a') return final && next === 'm' && to + 1 === end ? '\u0250\u0303^\u028A\u0303' : `${mark}\u0250\u0303${close}`;
        if (base === 'e') return `${mark}e^\u026A${close}`;
        return `${mark}${base === 'u' ? 'u\u0303' : base}${close}`;
      }
      if (base === 'a') {
        if ((strong && /[mn]/.test(next)) || (next === 'n' && beyond === 'h') || (index === 0 && stressed === 1 && count === 2 && next === 'n')) return `${mark}\u0250\u0303`;
        if (final && (to === end || (next === 's' && to + 1 === end))) return '\u00E6';
        if (!strong && (next === 'm' || next === 'n')) return `${mark}\u00E6`;
        if (index > stressed && next !== 'r') return '\u00E6';
        return `${mark}a`;
      }
      if (base === 'e') {
        if (final && (to === end || (next === 's' && to + 1 === end))) return 'y';
        if (letter === '\u00E9' || (strong && letter === 'e' && openEnding(word))) return `${mark}\u025B`;
        return `${mark}e`;
      }
      if (base === 'o') {
        if (final && (to === end || (next === 's' && to + 1 === end))) return '\u028A';
        if (letter === '\u00F3' || (strong && letter === 'o' && openEnding(word))) return `${mark}\u0254`;
        return `${mark}o`;
      }
      if (letter === '\u00FA' && next === 'm') return `${mark}u\u0303`;
      if (base === 'u' && next === 'n' && beyond === 'h') return `${mark}u\u0303`;
      if (!strong && base === 'i' && /^[\u00EAe]n/.test(word.slice(to)) && index === stressed - 1) return 'j';
      if (!strong && base === 'u' && /^(?:\u00E1ri|\u00EAn)/.test(word.slice(to))) return 'w';
      return mark + base;
    };
    // The next sound is an "i", so t and d soften.
    const soft = (i) => { const nucleus = nuclei[n]; if (!nucleus || nucleus.from !== i) return false; const base = PLAIN[at(i)] || at(i); return base === 'i' || (base === 'e' && n === count - 1 && n > stressed && !nucleus.glide && (i + 1 === end || (at(i + 1) === 's' && i + 2 === end))); };
    for (let i = 0; i < end; i++) {
      if (nuclei[n] && nuclei[n].from === i) { out += say(n); i = nuclei[n].to - 1; if (!nuclei[n].glide && /[mn]/.test(at(i + 1)) && !isVowel(i + 2) && !(at(i + 1) === 'n' && at(i + 2) === 'h') && !nuclei[n].semi && !/[\u00E3\u00F5]/.test(at(nuclei[n].from))) { if (at(i + 1) === 'm' && /[bp]/.test(at(i + 2))) out += 'm'; i++; } n++; continue; }
      const letter = at(i); const next = at(i + 1); const before = at(i - 1);
      switch (letter) {
        case 'u': case '\u00FC': if (before === 'q' || before === 'g') { if (/[ao\u00E1\u00E2\u00E3\u00F3\u00F4]/.test(next) || letter === '\u00FC') out += 'w'; } break;
        case 'c': if (next === 'h') { out += '\u0283'; i++; } else if (/[ei\u00E9\u00EA\u00ED]/.test(next)) out += 's'; else if (next === 'c' && !/[ei\u00E9\u00EA\u00ED]/.test(at(i + 2))) out += ''; else if (next === '\u00E7') out += 'k'; else out += 'k'; break;
        case '\u00E7': out += 's'; break;
        case 's':
          if (next === 's' || (next === 'c' && /[ei\u00E9\u00EA\u00ED]/.test(at(i + 2))) || next === '\u00E7') { out += 's'; i++; } else if (next === 'h') { out += '\u0283'; i++; } else if ((isVowel(i - 1) && isVowel(i + 1)) || (/^trans$/.test(word.slice(0, i + 1)) && isVowel(i + 1))) out += 'z'; else out += /[bdgmnvlrz]/.test(next) ? 'z' : 's'; break;
        case 'x':
          if (i === 0) out += '\u0283'; else if (before === 'e' && i === 1 && isVowel(i + 1)) out += 'z'; else if (before === 'e' && i === 1 && next === 'c' && /[ei\u00E9\u00EA]/.test(at(i + 2))) { out += 's'; i++; } else if (before === 'e' && next && !isVowel(i + 1)) out += 's'; else if (/(?:m\u00E1|pr\u00F3|apro|pro|ma|tr\u00F3)xim|trou?x|aux[i\u00ED]/.test(word)) out += 's'; else if (!next || (isVowel(i - 1) && /(?:t\u00E1xi|fix|flux|flex|sex|nex|max|tax|tox|oxi|ox$|plex|vex|gal\u00E1x|adox|odox|boxe|reflux|nox)/.test(word))) out += 'ks'; else out += '\u0283'; break;
        case 'g': if (/[ei\u00E9\u00EA\u00ED]/.test(next)) out += '\u0292'; else out += '\u0261'; break;
        case 'j': out += '\u0292'; break;
        case 'h': break;
        case 'n': if (next === 'h') { out += '\u0272'; i++; } else if (next !== 'n') out += 'n'; break;
        case 'm': if (next !== 'm') out += 'm'; break;
        case 'l':
          if (next === 'h') { out += 'lj'; i++; } else if (isVowel(i + 1)) out += 'l'; else if (next === 'l') out += ''; else if (/\u0254$/.test(out) || (before === '\u00FA')) out += 'l'; else out += PLAIN[before] === 'o' || before === 'o' || before === 'u' || PLAIN[before] === 'u' ? 'w' : /[\u028Aw]$/.test(out) ? '' : '^\u028A'; break;
        case 'r':
          if (next === 'r') { out += 'x'; i++; } else if (i === 0 || /[nls]/.test(before)) out += 'x'; else if (isVowel(i + 1)) out += isVowel(i - 1) ? '\u027E' : 'r'; else out += i === end - 1 ? 'r' : '\u027E\u0259'; break;
        case 't': if (next === 't') break; out += soft(i + 1) || (next === 'h' && soft(i + 2)) || (i === end - 1 && i > 0) ? 't^\u0283' : 't'; break;
        case 'd': if (next === 'd') break; out += soft(i + 1) ? 'd^\u0292' : 'd'; break;
        case 'q': out += 'k'; break;
        case 'p': if (next === 'h') { out += 'f'; i++; } else if (next !== 'p') out += 'p'; break;
        case 'w': out += 'w'; break;
        case 'y': out += 'i'; break;
        case 'z': out += i === end - 1 ? 's' : 'z'; break;
        default: if (/[bfkv]/.test(letter) && next !== letter) out += letter;
      }
    }
    return out;
  }

  const LETTERS = { pt: { a: 'a', b: 'be', c: 'ce', d: 'de', e: '\u00E9', f: '\u00E9fe', g: 'g\u00EA', h: 'ag\u00E1', i: 'i', j: 'j\u00F3ta', k: 'c\u00E1', l: '\u00E9le', m: '\u00EAme', n: '\u00EAne', o: '\u00F3', p: 'p\u00EA', q: 'qu\u00EA', r: '\u00E9rre', s: '\u00E9sse', t: 't\u00EA', u: 'u', v: 'v\u00EA', w: 'd\u00E1blio', x: 'xis', y: '\u00EDpsilon', z: 'z\u00EA' } };
  function spell(word) { return [...word].map((letter) => (LETTERS.pt[letter] && LETTERS.pt[letter] !== word ? portuguese(LETTERS.pt[letter]) : '')).filter(Boolean).join(' '); }

  // ---------------- English ----------------
  // `dictionary` is the text file: WORD<tab>sounds<tab>other ways to say it.
  function readDictionary(text) {
    const words = new Map();
    text.split('\n').forEach((line) => { if (!line || line[0] === ';') return; const [word, sounds] = line.split('\t'); if (sounds) words.set(word.toLowerCase(), sounds.trim()); });
    return words;
  }
  const EN_SPECIAL = { the: '\u00F0\u0259', a: '\u0250', an: '\u0259n', and: '\u00E6nd', of: '\u028Cv', to: 't\u028A', i: '\u02CCI', or: '\u0254\u0279', for: 'f\u0254\u0279', in: '\u026An', is: '\u026Az', it: '\u026At', at: '\u00E6t', as: '\u00E6z', that: '\u00F0\u00E6t', was: 'w\u028Cz', are: '\u0251\u0279', be: 'bi', with: 'w\u026A\u00F0', you: 'ju', your: 'j\u028A\u0279', we: 'wi', he: 'hi', she: '\u0283i', my: 'mI', on: '\u0254n', from: 'f\u0279\u028Cm' };
  const EN_RULES = [[/^kn/, 'n'], [/^wr/, '\u0279'], [/^tion$/, '\u0283\u0259n'], [/^tion/, '\u0283\u0259n'], [/^sion/, '\u0292\u0259n'], [/^ough/, 'O'], [/^igh/, 'I'], [/^tch/, '\u02A7'], [/^sch/, 'sk'], [/^ch/, '\u02A7'], [/^sh/, '\u0283'], [/^th/, '\u03B8'], [/^ph/, 'f'], [/^wh/, 'w'], [/^ck/, 'k'], [/^ng$/, '\u014B'], [/^qu/, 'kw'], [/^ee|^ea/, 'i'], [/^oo/, 'u'], [/^ou|^ow/, 'W'], [/^oi|^oy/, 'Y'], [/^ai|^ay|^ei|^ey/, 'A'], [/^au|^aw/, '\u0254'], [/^oa/, 'O'], [/^ar/, '\u0251\u0279'], [/^er|^ir|^ur/, '\u0259\u0279'], [/^or/, '\u0254\u0279'],
    [/^a(?=[^aeiou]e$)/, 'A'], [/^i(?=[^aeiou]e$)/, 'I'], [/^o(?=[^aeiou]e$)/, 'O'], [/^u(?=[^aeiou]e$)/, 'ju'], [/^y$/, 'i'], [/^e$/, ''], [/^c(?=[eiy])/, 's'], [/^g(?=[ei])/, '\u02A4'], [/^(.)\1/, null], [/^a$/, '\u0259'], [/^a/, '\u00E6'], [/^e/, '\u025B'], [/^i|^y(?=.)/, '\u026A'], [/^o$/, 'O'], [/^o/, '\u0251'], [/^u/, '\u028C'], [/^x/, 'ks'], [/^j/, '\u02A4'], [/^c|^q/, 'k'], [/^g/, '\u0261'], [/^r/, '\u0279']];
  function guess(word) {
    let out = ''; let left = word; let stressed = false; let first = true;
    while (left) {
      const [rule, sound] = EN_RULES.find(([pattern]) => pattern.test(left) && !(first && /^\^(?:e|a|o)\$$/.test(pattern.source) && word.length > 1)) || [/^./, left[0]];
      const took = rule.exec(left)[0].length;
      if (sound === null) { left = left.slice(1); continue; }
      if (!stressed && /^[iuAIOWY\u0251\u0254\u00E6\u025B\u026A\u028C\u0259j]/.test(sound) && !(sound === 'ju' && false)) { out += '\u02C8'; stressed = true; }
      out += sound; left = left.slice(took); first = false;
    }
    return out;
  }
  function english(word, dictionary, next) {
    if (word === 'the' && /^[aeiou]/.test(next || '')) return '\u00F0i';
    if (Object.prototype.hasOwnProperty.call(EN_SPECIAL, word)) return EN_SPECIAL[word];
    const polish = (sounds) => sounds.replace(/([\u02C8\u02CC]?)\u025C\u0279/g, (all, mark) => (mark ? all : '\u0259\u0279')).replace(/([aeiouAIOWY\u00E6\u0251\u0254\u025B\u026A\u028C\u0259\u0279])t(?=[i\u0259\u026AO])/g, '$1\u027E');
    const known = dictionary && dictionary.get(word);
    if (known) return polish(known);
    // An ending the dictionary may not list.
    const endings = [["'s", (base) => (/[sz\u0283\u0292\u02A7\u02A4]$/.test(base) ? '\u026Az' : /[ptkf\u03B8]$/.test(base) ? 's' : 'z')], ['es', () => '\u026Az'], ['s', (base) => (/[ptkf\u03B8]$/.test(base) ? 's' : 'z')], ['ing', () => '\u026A\u014B'], ['ed', (base) => (/[td]$/.test(base) ? '\u026Ad' : /[pkfs\u0283\u02A7\u03B8]$/.test(base) ? 't' : 'd')], ['ly', () => 'li'], ['er', () => '\u0259\u0279']];
    if (dictionary) for (const [ending, sound] of endings) if (word.endsWith(ending) && word.length > ending.length + 2) { const stem = word.slice(0, -ending.length); const base = dictionary.get(stem) || dictionary.get(`${stem}e`); if (base) return polish(base + sound(base)); }
    // Two known words in one.
    if (dictionary && word.length > 6) for (let i = word.length - 3; i >= 3; i--) { const a = dictionary.get(word.slice(0, i)); const b = dictionary.get(word.slice(i)); if (a && b) return polish(a) + polish(b).replace('\u02C8', '\u02CC'); }
    if (dictionary && !/[aeiouy]/.test(word)) return [...word].map((letter) => dictionary.get(letter) || '').join(' ');
    return guess(word);
  }

  // ---------------- Numbers and signs ----------------
  const PT_ONES = 'zero um dois tr\u00EAs quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove'.split(' ');
  const PT_TENS = '- - vinte trinta quarenta cinquenta sessenta setenta oitenta noventa'.split(' ');
  const PT_HUNDREDS = '- cento duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos'.split(' ');
  const EN_ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const EN_TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
  function numberWords(value, language) {
    const n = Math.floor(value);
    if (n >= 1e12) return String(n).split('').map((digit) => numberWords(Number(digit), language)).join(' ');
    if (language === 'pt') {
      const small = (x) => { if (x < 20) return PT_ONES[x]; if (x < 100) return PT_TENS[Math.floor(x / 10)] + (x % 10 ? ` e ${PT_ONES[x % 10]}` : ''); if (x === 100) return 'cem'; return PT_HUNDREDS[Math.floor(x / 100)] + (x % 100 ? ` e ${small(x % 100)}` : ''); };
      const parts = [[1e9, 'bilh\u00E3o', 'bilh\u00F5es'], [1e6, 'milh\u00E3o', 'milh\u00F5es'], [1e3, 'mil', 'mil']];
      let left = n; const out = [];
      parts.forEach(([size, one, many]) => { const x = Math.floor(left / size); left %= size; if (x) out.push(size === 1e3 && x === 1 ? 'mil' : `${small(x)} ${x === 1 ? one : many}`); });
      if (left || !out.length) { const last = small(left); if (out.length && (left < 100 || left % 100 === 0)) out.push(`e ${last}`); else out.push(last); }
      return out.join(' ');
    }
    const small = (x) => { if (x < 20) return EN_ONES[x]; if (x < 100) return EN_TENS[Math.floor(x / 10)] + (x % 10 ? ` ${EN_ONES[x % 10]}` : ''); return `${EN_ONES[Math.floor(x / 100)]} hundred${x % 100 ? ` ${small(x % 100)}` : ''}`; };
    if (n >= 1100 && n < 2100 && n % 1000 >= 10 && Math.floor(n / 100) % 10 !== 0) return `${small(Math.floor(n / 100))} ${n % 100 ? (n % 100 < 10 ? `oh ${small(n % 100)}` : small(n % 100)) : 'hundred'}`;
    let left = n; const out = [];
    [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']].forEach(([size, name]) => { const x = Math.floor(left / size); left %= size; if (x) out.push(`${small(x)} ${name}`); });
    if (left || !out.length) out.push(small(left));
    return out.join(' ');
  }

  const PT_FEMALE = (words) => words.replace(/\bum$/, 'uma').replace(/\bdois$/, 'duas').replace(/entos\b/g, 'entas');
  function readOut(text, language) {
    const pt = language === 'pt';
    const say = (n) => numberWords(Number(n), language);
    const group = pt ? /(\d)\.(?=\d{3}(?!\d))/g : /(\d),(?=\d{3}(?!\d))/g;
    const decimal = pt ? /(\d+),(\d+)/g : /(\d+)\.(\d+)/g;
    const money = (amount, one, many, cent, cents) => { const [whole, part] = amount.split(pt ? ',' : '.'); const n = Number(whole); const c = part ? Number(part.padEnd(2, '0').slice(0, 2)) : 0; const joined = [n || !c ? `${say(n)} ${pt && n >= 1e6 && n % 1e6 === 0 ? 'de ' : ''}${n === 1 ? one : many}` : '', c ? `${say(c)} ${c === 1 ? cent : cents}` : ''].filter(Boolean); return joined.join(pt ? ' e ' : ' and '); };
    let out = text.normalize('NFC').replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]|\s-\s/g, ' \u2014 ').replace(/\.{3}/g, '\u2026').replace(group, '$1');
    if (pt) {
      out = out.replace(/R\$\s?(\d+(?:,\d+)?)/g, (_, n) => money(n, 'real', 'reais', 'centavo', 'centavos')).replace(/(?:US)?\$\s?(\d+(?:,\d+)?)/g, (_, n) => money(n, 'd\u00F3lar', 'd\u00F3lares', 'centavo', 'centavos')).replace(/\u20AC\s?(\d+(?:,\d+)?)/g, (_, n) => money(n, 'euro', 'euros', 'centavo', 'centavos'))
        .replace(/\b(\d{1,2})(?:h|:)(\d{2})(?:min)?\b/g, (_, h, m) => `${PT_FEMALE(say(h))} ${Number(h) === 1 ? 'hora' : 'horas'}${Number(m) ? ` e ${say(m)}` : ''}`).replace(/\b(\d{1,2})h\b/g, (_, h) => `${PT_FEMALE(say(h))} ${Number(h) === 1 ? 'hora' : 'horas'}`)
        .replace(/(\d)\s?%/g, '$1 por cento').replace(/(\d+)\u00BA/g, (_, n) => ordinal(Number(n))).replace(/(\d+)\u00AA/g, (_, n) => ordinal(Number(n)).replace(/o\b/g, 'a'))
        .replace(/\bSr\.\s/g, 'senhor ').replace(/\bSra\.\s/g, 'senhora ').replace(/\bDr\.\s/g, 'doutor ').replace(/\bDra\.\s/g, 'doutora ').replace(/\betc\b\.?/g, 'etc\u00E9tera').replace(/\bkm\b/g, 'quil\u00F4metros').replace(/\bkg\b/g, 'quilos').replace(/\bvc\b/gi, 'voc\u00EA').replace(/&/g, ' e ').replace(/\+/g, ' mais ').replace(/@/g, ' arroba ');
    } else {
      out = out.replace(/\$\s?(\d+(?:\.\d+)?)/g, (_, n) => money(n, 'dollar', 'dollars', 'cent', 'cents')).replace(/\u00A3\s?(\d+(?:\.\d+)?)/g, (_, n) => money(n, 'pound', 'pounds', 'penny', 'pence')).replace(/\u20AC\s?(\d+(?:\.\d+)?)/g, (_, n) => money(n, 'euro', 'euros', 'cent', 'cents'))
        .replace(/\b(\d{1,2}):(\d{2})\b/g, (_, h, m) => `${say(h)} ${Number(m) ? (Number(m) < 10 ? `oh ${say(m)}` : say(m)) : "o'clock"}`).replace(/(\d)\s?%/g, '$1 percent').replace(/\b(\d+)(?:st|nd|rd|th)\b/g, (_, n) => ordinalEnglish(say(n)))
        .replace(/\bMr\.\s/g, 'mister ').replace(/\bMrs\.\s/g, 'missus ').replace(/\bDr\.\s/g, 'doctor ').replace(/\betc\b\.?/g, 'etcetera').replace(/&/g, ' and ').replace(/\+/g, ' plus ').replace(/@/g, ' at ');
    }
    return out.replace(decimal, (_, a, b) => `${say(a)} ${pt ? 'v\u00EDrgula' : 'point'} ${pt && !b.startsWith('0') && b.length < 3 ? say(b) : [...b].map(say).join(' ')}`).replace(/\d+/g, (n) => ` ${say(n)} `).replace(/\s+/g, ' ').replace(/\s+([,.;:!?\u2026])/g, '$1').trim();
  }
  function ordinal(n) { const ones = 'z\u00E9simo primeiro segundo terceiro quarto quinto sexto s\u00E9timo oitavo nono'.split(' '); const tens = '- d\u00E9cimo vig\u00E9simo trig\u00E9simo quadrag\u00E9simo quinquag\u00E9simo sexag\u00E9simo septuag\u00E9simo octog\u00E9simo nonag\u00E9simo'.split(' '); if (n < 1 || n > 99) return numberWords(n, 'pt'); return [n >= 10 ? tens[Math.floor(n / 10)] : '', n % 10 ? ones[n % 10] : ''].filter(Boolean).join(' '); }
  function ordinalEnglish(words) { const last = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }; return words.replace(/(\w+)$/, (word) => last[word] || (word.endsWith('y') ? `${word.slice(0, -1)}ieth` : `${word}th`)); }

  // ---------------- Text to the model's letters ----------------
  function toSounds(text, language, dictionary) {
    const pieces = readOut(text, language).toLowerCase().match(/[\p{L}\p{M}']+|[.,;:!?\u2014\u2026"()\u201C\u201D]|\s+/gu) || [];
    const wordsOnly = pieces.filter((piece) => /\p{L}/u.test(piece));
    let at = 0;
    const sounds = pieces.map((piece) => {
      if (/^\s+$/.test(piece)) return ' ';
      if (!/\p{L}/u.test(piece)) return piece;
      const next = wordsOnly[++at];
      if (language === 'pt') return portuguese(piece.replace(/'/g, '').replace(/\u00F1/g, 'nh'));
      return english(piece.normalize('NFD').replace(/\p{M}/gu, '').replace(/^'|'$/g, ''), dictionary, next);
    }).join('');
    // Two letters with a tie are one letter in this model.
    const ties = { 'a^\u026A': 'I', 'a^\u028A': 'W', 'd^\u0292': '\u02A4', 'e^\u026A': 'A', 'o^\u028A': 'O', 't^\u0283': '\u02A7', '\u0254^\u026A': 'Y' };
    return (language === 'pt' ? sounds.replace(/.\^./gu, (pair) => ties[pair] || pair.replace('^', '')).replace(/\^/g, '') : sounds).replace(/ +/g, ' ').trim();
  }
  const toIds = (sounds) => [...sounds].map((letter) => VOCAB[letter]).filter((id) => id !== undefined);

  // Sentences, joined while they fit and split again when one is too long.
  // Returns [{ ids, pause }], the pause in seconds after each.
  function plan(text, language, dictionary) {
    const parts = [];
    text.split(/\n+/).map((line) => line.trim()).filter(Boolean).forEach((line) => {
      const sentences = line.match(/[^.!?\u2026]+(?:[.!?\u2026]+["')\u201D]*(?=\s|$)|[.!?\u2026]+(?=\S)|$)/g) || [line];
      const joined = []; sentences.forEach((sentence) => { const last = joined[joined.length - 1]; if (last && (!/[.!?\u2026]["')\u201D]*$/.test(last) || /\b(?:Sr|Sra|Dr|Dra|Mr|Mrs|etc|p)\.$/.test(last) || /\d\.$/.test(last) && /^\d/.test(sentence))) joined[joined.length - 1] = last + sentence; else joined.push(sentence); });
      joined.forEach((sentence, index) => {
        const whole = toIds(toSounds(sentence, language, dictionary));
        if (!whole.length) return;
        const pause = index === joined.length - 1 ? 0.45 : 0.25;
        if (whole.length <= MOST) { parts.push({ ids: whole, pause }); return; }
        // Too long: at commas, then at spaces.
        let current = []; let last = -1; const flush = (upTo) => { const piece = current.slice(0, upTo); current = current.slice(upTo); last = -1; if (piece.length) parts.push({ ids: piece, pause: 0.08 }); };
        whole.forEach((id) => { current.push(id); if (id === VOCAB[','] || id === VOCAB[';'] || id === VOCAB[':'] || (id === VOCAB[' '] && last < MOST * 0.6)) last = current.length; if (current.length >= MOST) flush(last > 0 ? last : current.length); });
        flush(current.length); if (parts.length) parts[parts.length - 1].pause = pause;
      });
    });
    return parts;
  }

  // The model leaves silence around each piece; keep a little of it.
  function trimSilence(audio) {
    let from = 0; let to = audio.length;
    while (from < to && Math.abs(audio[from]) < 0.005) from++;
    while (to > from && Math.abs(audio[to - 1]) < 0.005) to--;
    const keep = Math.round(RATE * 0.03);
    return audio.subarray(Math.max(0, from - keep), Math.min(audio.length, to + keep));
  }

  return { RATE, MOST, VOCAB, portuguese, english, readDictionary, numberWords, readOut, toSounds, toIds, plan, trimSilence };
});
