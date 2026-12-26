/* 聽音寫鋼琴譜 — Application Logic */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const framed = window.top !== window.self;
  const SR = 22050;
  const MAX_UNDO = 50;

  let frames = null;
  let onsets = null;
  let rawNotes = [];
  let nextNoteId = 1;
  let score = null;
  let model = null;
  let player = null;
  let titleTimer = null;
  let sourceMedia = null; // { url, type: 'video'|'audio', name }
  let localMute = false;
  let sustainDown = false;
  let selectedAudioDeviceId = '';
  let midiAccessObj = null;
  const sustainedHeld = new Map(); // src -> heldEntry kept alive by CC64 pedal
  const midiListeners = new Set();
  const scoreListeners = new Set();
  const statusListeners = new Set();

  // 彈琴寫譜狀態：origin＝第一小節秒數（null 表示音檔來源，以第一個音為準），cursor＝下一個音的位置（十六分音符）
  let origin = null;
  let cursor = 0;
  let working = false;
  let live = null;
  let chordAt = null;
  let selected = null; // { s, p, ids }
  let barLens = []; // 匯入樂譜時各小節的長度（十六分音符）；空的或超出範圍就用拍號算
  const undoStack = [];
  const held = new Map();

  /* ---------- 常數與選單 ---------- */
  const KEYS = [
    [-6, 'G♭ 大調／e♭ 小調（6♭）', 'Gb'],
    [-5, 'D♭ 大調／b♭ 小調（5♭）', 'Db'],
    [-4, 'A♭ 大調／f 小調（4♭）', 'Ab'],
    [-3, 'E♭ 大調／c 小調（3♭）', 'Eb'],
    [-2, 'B♭ 大調／g 小調（2♭）', 'Bb'],
    [-1, 'F 大調／d 小調（1♭）', 'F'],
    [0,  'C 大調／a 小調', 'C'],
    [1,  'G 大調／e 小調（1♯）', 'G'],
    [2,  'D 大調／b 小調（2♯）', 'D'],
    [3,  'A 大調／f♯ 小調（3♯）', 'A'],
    [4,  'E 大調／c♯ 小調（4♯）', 'E'],
    [5,  'B 大調／g♯ 小調（5♯）', 'B'],
    [6,  'F♯ 大調／d♯ 小調（6♯）', 'F#'],
  ];
  const PC = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const LENS = [16, 12, 8, 6, 4, 3, 2, 1];
  const TYPES = {
    16: ['whole', 0],
    12: ['half', 1],
    8:  ['half', 0],
    6:  ['quarter', 1],
    4:  ['quarter', 0],
    3:  ['eighth', 1],
    2:  ['eighth', 0],
    1:  ['16th', 0],
  };
  const SHARP_ORDER = 'FCGDAEB';
  const FLAT_ORDER = 'BEADGCF';
  const SPELL_S = [['C',0],['C',1],['D',0],['D',1],['E',0],['F',0],['F',1],['G',0],['G',1],['A',0],['A',1],['B',0]];
  const SPELL_F = [['C',0],['D',-1],['D',0],['E',-1],['E',0],['F',0],['G',-1],['G',0],['A',-1],['A',0],['B',-1],['B',0]];

  const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const PC_FIFTHS = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 };
  const CODES = [
    // 下排 Z–M：低一個八度（預設 C3–B3，左手區）
    'KeyZ','KeyS','KeyX','KeyD','KeyC','KeyV','KeyG','KeyB','KeyH','KeyN','KeyJ','KeyM',
    // 上排 Q–]：高一個半八度（預設 C4–G5，右手區）
    'KeyQ','Digit2','KeyW','Digit3','KeyE','KeyR','Digit5','KeyT','Digit6','KeyY','Digit7','KeyU',
    'KeyI','Digit9','KeyO','Digit0','KeyP','BracketLeft','Equal','BracketRight',
  ];
  const CODE_LABELS = { BracketLeft: '[', Equal: '=', BracketRight: ']' };
  const codeLabel = c => CODE_LABELS[c] || c.slice(-1);
  const LOCKED_LIVE = ['bpm','bpmDown','bpmUp','autoBpm','meter','kMode','modeLiveBtn','modeStepBtn','homeBtn','undoBtn','clearBtn','delBtn','recBtn','fileIn','demoBtn','playBtn'];
  const LOCKED_REC = ['liveBtn','fileIn','demoBtn'];

  $('key').innerHTML = '<option value="auto">自動判斷</option>' +
    KEYS.map(k => `<option value="${k[0]}">${k[1]}</option>`).join('');
  $('split').innerHTML = [55, 57, 59, 60, 62, 64, 65]
    .map(m => `<option value="${m}"${m === 60 ? ' selected' : ''}>${PC[m % 12]}${Math.floor(m / 12) - 1}${m === 60 ? '（中央 C）' : ''} 起</option>`)
    .join('');
  if (framed) $('printNote').hidden = false;

  const setStatus = (text, warn = false) => {
    const el = $('status');
    el.textContent = text;
    el.classList.toggle('warn', !!warn);
    for (const fn of statusListeners) fn({ text, warn, working });
  };
  const setProg = p => {
    const pct = Math.round(Math.max(0, Math.min(1, p)) * 100);
    $('prog').style.width = `${pct}%`;
    for (const fn of statusListeners) fn({ prog: pct, working });
  };
  const setPianoBadge = (text, state = '') => {
    const pill = $('pianoPill');
    $('pianoInfo').textContent = text;
    pill.classList.toggle('ready', state === 'ready');
    pill.classList.toggle('fallback', state === 'fallback');
  };
  const makeNote = n => ({ id: nextNoteId++, ...n });

  /* ---------- 主題切換 ---------- */
  function applyTheme(theme) {
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.dataset.theme = theme;
      try { localStorage.setItem('piano-score-theme', theme); } catch {}
    } else {
      delete document.documentElement.dataset.theme;
      try { localStorage.removeItem('piano-score-theme'); } catch {}
    }
    const isDark = theme === 'dark' ||
      (!theme && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    const btn = $('themeBtn');
    if (btn) {
      btn.textContent = isDark ? '☀' : '☾';
      btn.title = isDark ? '切換至淺色模式' : '切換至深色模式';
      btn.setAttribute('aria-label', btn.title);
    }
  }
  {
    let saved = null;
    try { saved = localStorage.getItem('piano-score-theme'); } catch {}
    applyTheme(saved);
  }
  $('themeBtn').addEventListener('click', () => {
    const currentDark = document.documentElement.dataset.theme === 'dark' ||
      (!document.documentElement.dataset.theme && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    applyTheme(currentDark ? 'light' : 'dark');
  });

  /* ---------- 讀取聲音與辨識 ---------- */
  async function decodeToMono(arrayBuf) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    let buf;
    try {
      buf = await ac.decodeAudioData(arrayBuf);
    } finally {
      ac.close();
    }
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * SR)), SR);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start();
    return (await off.startRendering()).getChannelData(0);
  }

  async function getModel() {
    if (!model) {
      if (!window.tf || !window.BasicPitchLib) {
        throw new Error('辨識程式沒有載入，請檢查網路後重新整理。');
      }
      model = new BasicPitchLib.BasicPitch(tf.loadGraphModel('model/model.json'));
    }
    return model;
  }

  function busy(b) {
    working = b;
    $('demoBtn').disabled = $('fileIn').disabled = $('recBtn').disabled = $('liveBtn').disabled = b;
    if (!b) setProg(1);
  }

  async function transcribe(samples, label) {
    if (samples.length < SR * 0.5) {
      setStatus('聲音太短，至少要半秒。', true);
      return;
    }
    const secs = samples.length / SR;
    busy(true);
    try {
      setStatus('載入辨識模型…');
      setProg(0);
      const bp = await getModel();
      setStatus(`辨識中：${label}（${secs.toFixed(1)} 秒）`);
      const F = [];
      const O = [];
      await bp.evaluateModel(
        samples,
        (f, o) => { F.push(...f); O.push(...o); },
        p => { setProg(p); setStatus(`辨識中：${label}（${Math.round(p * 100)}%）`); }
      );
      frames = F;
      onsets = O;
      decodeNotes();
      if (!rawNotes.length) {
        setStatus('沒有辨識出音符。試試調高靈敏度，或換一段比較清楚的錄音。', true);
        return;
      }
      $('bpm').value = estimateBpm(rawNotes);
      render();
      setStatus(`完成：${label}，辨識出 ${rawNotes.length} 個音。速度和調號是自動估的，請對照修正。`);
    } catch (e) {
      console.error(e);
      setStatus('辨識失敗：' + (e.message || e), true);
    } finally {
      busy(false);
    }
  }

  function decodeNotes() {
    const s = +$('sens').value;
    const L = BasicPitchLib;
    const ev = L.outputToNotesPoly(frames, onsets, 0.65 - 0.4 * s, 0.45 - 0.25 * s, 8, true, null, null, true);
    const sorted = L.noteFramesToTime(ev)
      .filter(n => n.pitchMidi >= 21 && n.pitchMidi <= 108)
      .map(n => makeNote({ p: n.pitchMidi, t: n.startTimeSeconds, d: n.durationSeconds, a: n.amplitude }))
      .sort((a, b) => a.t - b.t || a.p - b.p);

    // 模型有時把一個音切成「很短的頭＋本體」兩段，接起來
    const lastBy = {};
    const keep = [];
    for (const n of sorted) {
      const prev = lastBy[n.p];
      if (prev && prev.d < 0.15 && n.t - (prev.t + prev.d) < 0.04) {
        prev.d = n.t + n.d - prev.t;
        prev.a = Math.max(prev.a, n.a);
        continue;
      }
      lastBy[n.p] = n;
      keep.push(n);
    }
    rawNotes = keep;
  }

  /* ---------- 估速度與調號 ---------- */
  function estimateBpm(notes) {
    const on = [];
    for (const n of notes) {
      if (!on.length || n.t - on[on.length - 1] > 0.05) on.push(n.t);
    }
    if (on.length < 4) return 90;
    let best = 90;
    let bs = -Infinity;
    for (let bpm = 50; bpm <= 160; bpm++) {
      const e = 30 / bpm; // 八分音符秒數
      let sc = 0;
      for (const t of on) {
        const x = (t - on[0]) / e;
        const d = (x - Math.round(x)) * e;
        sc += Math.exp(-(d * d) / 0.0025);
      }
      sc = sc / on.length - 0.0015 * Math.abs(bpm - 95);
      if (sc > bs) { bs = sc; best = bpm; }
    }
    return best;
  }

  function corr(a, b) {
    const ma = a.reduce((s, x) => s + x, 0) / 12;
    const mb = b.reduce((s, x) => s + x, 0) / 12;
    let n = 0, da = 0, db = 0;
    for (let i = 0; i < 12; i++) {
      n += (a[i] - ma) * (b[i] - mb);
      da += (a[i] - ma) ** 2;
      db += (b[i] - mb) ** 2;
    }
    return n / Math.sqrt(da * db || 1);
  }

  function detectKey(notes) {
    const h = new Array(12).fill(0);
    for (const n of notes) h[n.p % 12] += n.d;
    let best = 0;
    let bs = -2;
    for (let r = 0; r < 12; r++) {
      const rot = h.map((_, i) => h[(i + r) % 12]);
      const cM = corr(rot, MAJ);
      const cm = corr(rot, MIN);
      if (cM > bs) { bs = cM; best = PC_FIFTHS[r]; }
      if (cm > bs) { bs = cm; best = PC_FIFTHS[(r + 3) % 12]; }
    }
    return best;
  }

  /* ---------- 量化與排譜 ---------- */
  function spell(midi, fifths) {
    const [step, alter] = (fifths < 0 ? SPELL_F : SPELL_S)[midi % 12];
    return { step, alter, oct: Math.floor(midi / 12) - 1, midi };
  }

  function keyAlters(fifths) {
    const m = {};
    for (let i = 0; i < Math.abs(fifths); i++) {
      m[(fifths > 0 ? SHARP_ORDER : FLAT_ORDER)[i]] = fifths > 0 ? 1 : -1;
    }
    return m;
  }

  function splitLen(len) {
    const out = [];
    while (len > 0) {
      const l = LENS.find(x => x <= len);
      out.push(l);
      len -= l;
    }
    return out;
  }

  function buildScore() {
    const bpm = bpmNow();
    const [num, den] = $('meter').value.split('/').map(Number);
    const M = (num * 16) / den;
    const grid = +$('grid').value;
    const split = +$('split').value;
    const fifths = $('key').value === 'auto' ? detectKey(rawNotes) : +$('key').value;
    const u = 60 / bpm / 4;
    const t0 = origin ?? rawNotes[0].t;
    const seen = new Map();
    const q = [];

    for (const n of rawNotes) {
      const s = Math.max(0, Math.round((n.t - t0) / u / grid) * grid);
      const d = Math.max(grid, Math.round(n.d / u / grid) * grid);
      const k = `${s}:${n.p}`;
      if (seen.has(k)) {
        seen.get(k).ids.push(n.id);
        continue;
      }
      const entry = { p: n.p, s, d, a: n.a, step: n.step, hand: n.hand || null, ids: [n.id] };
      seen.set(k, entry);
      q.push(entry);
    }

    const end = Math.max(...q.map(n => n.s + n.d));
    const slack = q.some(n => n.step && n.s + n.d === end) ? 0 : 4;
    const need = Math.max(1, end - slack, Math.max(...q.map(n => n.s)) + 1);
    const starts = [0]; // 各小節起點，最後一項是全曲終點
    while (starts[starts.length - 1] < need || starts.length <= barLens.length) {
      starts.push(starts[starts.length - 1] + (barLens[starts.length - 1] || M));
    }
    const bars = starts.length - 1;
    const total = starts[bars];
    const sigs = [`${num}/${den}`]; // 弱起小節不另標拍號
    for (let b = 1; b < bars; b++) {
      const l = starts[b + 1] - starts[b];
      sigs.push(l === M ? sigs[0] : l % 4 === 0 ? `${l / 4}/4` : l % 2 === 0 ? `${l / 2}/8` : `${l}/16`);
    }
    for (const n of q) n.d = Math.min(n.d, total - n.s);

    const isRightHand = n => n.hand ? n.hand === 'R' : n.p >= split;
    const staffs = [q.filter(isRightHand), q.filter(n => !isRightHand(n))].map(ns => {
      const byS = new Map();
      for (const n of ns) {
        if (!byS.has(n.s)) byS.set(n.s, []);
        byS.get(n.s).push(n);
      }
      const heads16 = [...byS.keys()].sort((a, b) => a - b);
      const segs = [];
      let pos = 0;

      heads16.forEach((s, i) => {
        if (s > pos) segs.push({ s: pos, len: s - pos, ps: null, noteIds: null });
        const nx = i + 1 < heads16.length ? heads16[i + 1] : total;
        const chord = byS.get(s).slice().sort((a, b) => a.p - b.p);
        const len = Math.min(Math.max(...chord.map(n => n.d)), nx - s);
        segs.push({ s, len, ps: chord.map(n => n.p), noteIds: chord.map(n => n.ids) });
        pos = s + len;
      });
      if (pos < total) segs.push({ s: pos, len: total - pos, ps: null, noteIds: null });

      const measures = Array.from({ length: bars }, () => []);
      for (const g of segs) {
        let s = g.s;
        let left = g.len;
        while (left > 0) {
          const b = starts.findIndex(x => x > s) - 1;
          const room = starts[b + 1] - s;
          const take = Math.min(left, room);
          const parts = splitLen(take);
          parts.forEach((l, i) => {
            const last = left - take === 0 && i === parts.length - 1;
            measures[b].push({
              s: g.s,
              len: l,
              ps: g.ps,
              noteIds: g.noteIds,
              tieOut: !!g.ps && !last,
              tieIn: !!g.ps && !(s === g.s && i === 0),
            });
          });
          s += take;
          left -= take;
        }
      }
      return measures.map((m, b) => (m.every(x => !x.ps) ? [{ len: starts[b + 1] - starts[b], ps: null, whole: true }] : m));
    });

    return {
      t0,
      bpm,
      num,
      den,
      M,
      fifths,
      bars,
      starts,
      sigs,
      staffs,
      notes: q,
      grid,
      title: $('title').value.trim() || '未命名樂曲',
    };
  }

  /* ---------- ABC 記譜 ---------- */
  function abcPitch(sp) {
    return sp.oct >= 5
      ? sp.step.toLowerCase() + "'".repeat(sp.oct - 5)
      : sp.step + ','.repeat(4 - sp.oct);
  }

  function toAbc(sc) {
    const ka = keyAlters(sc.fifths);
    const keyName = KEYS.find(k => k[0] === sc.fifths)[2];
    const per = +$('perLine').value;
    const voiceBars = sc.staffs.map(measures => measures.map((items, b) => {
      const acc = {};
      const sig = b && sc.sigs[b] !== sc.sigs[b - 1] ? `[M:${sc.sigs[b]}]` : '';
      return sig + items.map(it => {
        if (!it.ps) return 'z' + it.len;
        const notes = it.ps.map(p => {
          const sp = spell(p, sc.fifths);
          const k = sp.step + sp.oct;
          const cur = k in acc ? acc[k] : (ka[sp.step] || 0);
          let a = '';
          if (sp.alter !== cur) {
            a = sp.alter === 1 ? '^' : sp.alter === -1 ? '_' : '=';
            acc[k] = sp.alter;
          }
          return a + abcPitch(sp);
        });
        const body = notes.length > 1 ? '[' + notes.join('') + ']' : notes[0];
        return body + it.len + (it.tieOut ? '-' : '');
      }).join(' ');
    }));

    const safe = sc.title.replace(/[\r\n%]/g, ' ');
    let abc = `X:1\nT:${safe}\nM:${sc.num}/${sc.den}\nL:1/16\nQ:1/4=${sc.bpm}\nK:${keyName}\n%%score {RH LH}\nV:RH clef=treble\nV:LH clef=bass\n`;
    for (let i = 0; i < sc.bars; i += per) {
      const endMark = i + per >= sc.bars ? '|]' : '|';
      ['RH', 'LH'].forEach((v, vi) => {
        abc += `[V:${v}] ` + voiceBars[vi].slice(i, i + per).join(' | ') + ' ' + endMark + '\n';
      });
    }
    return abc;
  }

  function render() {
    if (!rawNotes.length || !window.ABCJS) return;
    score = buildScore();
    const abc = toAbc(score);
    $('empty').hidden = true;
    ABCJS.renderAbc('paper', abc, {
      add_classes: true,
      responsive: 'resize',
      staffwidth: 760,
      oneSvgPerLine: true,
      paddingtop: 0,
      paddingbottom: 10,
      paddingleft: 0,
      paddingright: 4,
      format: {
        titlefont: '"Noto Serif TC" 22',
        tempofont: '"Noto Sans TC" 12',
      },
    });
    select(null);
    const keyLabel = KEYS.find(k => k[0] === score.fifths)[1];
    $('info').textContent = `${score.bars} 小節 · ${score.notes.length} 音 · ${keyLabel}${$('key').value === 'auto' ? '（自動）' : ''} · ${saveDraft() ? '已自動存檔' : '⚠ 無法自動存檔，請匯出'}`;
    for (const id of ['printBtn', 'xmlBtn', 'midBtn', 'playBtn', 'goPracticeBtn']) {
      if ($(id)) $(id).disabled = false;
    }
    for (const fn of scoreListeners) fn(score);
  }

  /* ---------- MusicXML & MIDI ---------- */
  function esc(s) {
    return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  }

  function toMusicXml(sc) {
    const out = [];
    for (let b = 0; b < sc.bars; b++) {
      const len = sc.starts[b + 1] - sc.starts[b];
      let x = `<measure number="${b + 1}"${b === 0 && len < sc.M ? ' implicit="yes"' : ''}>`;
      if (b === 0) {
        x += `<attributes><divisions>4</divisions><key><fifths>${sc.fifths}</fifths></key><time><beats>${sc.num}</beats><beat-type>${sc.den}</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${sc.bpm}</per-minute></metronome></direction-type><sound tempo="${sc.bpm}"/></direction>`;
      } else if (sc.sigs[b] !== sc.sigs[b - 1]) {
        const [n, d] = sc.sigs[b].split('/');
        x += `<attributes><time><beats>${n}</beats><beat-type>${d}</beat-type></time></attributes>`;
      }
      sc.staffs.forEach((measures, si) => {
        if (si === 1) x += `<backup><duration>${len}</duration></backup>`;
        const voice = si === 0 ? 1 : 5;
        for (const it of measures[b]) {
          if (!it.ps) {
            x += `<note><rest${it.whole ? ' measure="yes"' : ''}/><duration>${it.len}</duration><voice>${voice}</voice>${it.whole ? '' : `<type>${TYPES[it.len][0]}</type>${TYPES[it.len][1] ? '<dot/>' : ''}`}<staff>${si + 1}</staff></note>`;
            continue;
          }
          it.ps.forEach((p, i) => {
            const sp = spell(p, sc.fifths);
            const ties = (it.tieIn ? '<tie type="stop"/>' : '') + (it.tieOut ? '<tie type="start"/>' : '');
            const tied = (it.tieIn ? '<tied type="stop"/>' : '') + (it.tieOut ? '<tied type="start"/>' : '');
            x += `<note>${i ? '<chord/>' : ''}<pitch><step>${sp.step}</step>${sp.alter ? `<alter>${sp.alter}</alter>` : ''}<octave>${sp.oct}</octave></pitch><duration>${it.len}</duration>${ties}<voice>${voice}</voice><type>${TYPES[it.len][0]}</type>${TYPES[it.len][1] ? '<dot/>' : ''}<staff>${si + 1}</staff>${tied ? `<notations>${tied}</notations>` : ''}</note>`;
          });
        }
      });
      out.push(x + '</measure>');
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0"><work><work-title>${esc(sc.title)}</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${out.join('\n')}</part></score-partwise>\n`;
  }

  function toMidi(sc) {
    const TPQ = 480;
    const T16 = TPQ / 4;
    const vlq = n => {
      const b = [n & 127];
      while ((n >>= 7)) b.unshift((n & 127) | 128);
      return b;
    };
    const ev = [];
    for (const n of sc.notes) {
      const v = Math.max(30, Math.min(120, Math.round(40 + n.a * 90)));
      ev.push([n.s * T16, 1, [0x90, n.p, v]], [(n.s + n.d) * T16, 0, [0x80, n.p, 0]]);
    }
    sc.sigs.forEach((sig, b) => {
      if (!b || sig === sc.sigs[b - 1]) return;
      const [n, d] = sig.split('/').map(Number);
      ev.push([sc.starts[b] * T16, -1, [0xff, 0x58, 4, n, Math.log2(d), 24, 8]]);
    });
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const us = Math.round(60000000 / sc.bpm);
    const trk = [
      0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255,
      0, 0xff, 0x58, 4, sc.num, Math.log2(sc.den), 24, 8,
      0, 0xc0, 0,
    ];
    let last = 0;
    for (const [t, , m] of ev) {
      trk.push(...vlq(t - last), ...m);
      last = t;
    }
    trk.push(0, 0xff, 0x2f, 0);
    const L = trk.length;
    return new Uint8Array([
      0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, TPQ >> 8, TPQ & 255,
      0x4d, 0x54, 0x72, 0x6b, L >>> 24, (L >> 16) & 255, (L >> 8) & 255, L & 255,
      ...trk,
    ]);
  }

  /* ---------- 下載 ---------- */
  const crcT = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function zip1(name, data) {
    const nm = new TextEncoder().encode(name);
    let c = 0xffffffff;
    for (const b of data) c = crcT[(c ^ b) & 255] ^ (c >>> 8);
    c = (c ^ 0xffffffff) >>> 0;
    const le = (n, w) => Array.from({ length: w }, (_, i) => (n >>> (8 * i)) & 255);
    const head = [...le(c, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(nm.length, 2)];
    const loc = [0x50,0x4b,3,4,20,0,0,8,0,0,0,0,0,0, ...head, 0,0];
    const cen = [0x50,0x4b,1,2,20,0,20,0,0,8,0,0,0,0,0,0, ...head, 0,0,0,0,0,0,0,0,0,0,0,0,0,0];
    const endr = [0x50,0x4b,5,6,0,0,0,0,1,0,1,0, ...le(cen.length + nm.length, 4), ...le(loc.length + nm.length + data.length, 4), 0,0];
    return new Uint8Array([...loc, ...nm, ...data, ...cen, ...nm, ...endr]);
  }

  async function save(name, data, mime) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    if (framed) {
      const dl = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
      if (!dl) {
        setStatus('這個預覽畫面不能下載檔案。把網頁放到 GitHub Pages 等一般網址開啟就能下載。', true);
        return;
      }
      let fname = name;
      let payload = bytes;
      if (!/\.(html|txt|json|pdf)$/i.test(name)) {
        fname = name + '.zip';
        payload = zip1(name, bytes);
      }
      try {
        await dl.save({ filename: fname, data: payload });
        setStatus(`已下載 ${fname}${fname !== name ? `（解壓縮後就是 ${name}）` : ''}`);
      } catch (e) {
        if (e && e.code !== 'declined') setStatus('下載沒有完成：' + (e.message || e.code || e), true);
      }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: mime }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  const fileBase = () => (score?.title || '樂譜').replace(/[\\/:*?"<>|]/g, '_');

  function printHtml() {
    const svgs = [...$('paper').querySelectorAll('svg')].map(s => s.outerHTML).join('\n');
    return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(score.title)}</title><style>@page{size:A4;margin:14mm 12mm}body{margin:0;background:#fff}main{max-width:186mm;margin:0 auto}svg{display:block;width:100%;height:auto;break-inside:avoid}p{font:13px sans-serif;color:#666}@media print{p{display:none}}</style></head><body><p>列印視窗沒有跳出來的話，按 Ctrl+P（Mac 按 ⌘P）。</p><main>${svgs}</main><script>addEventListener('load',()=>setTimeout(()=>print(),300))<\/script></body></html>`;
  }

  /* ---------- 鋼琴音色 ---------- */
  const PIANO_SITE = 'https://cormort.github.io/chiptune-audio/';
  let ac = null;
  let out = null;
  let sampler = null;

  function audio() {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      out = ac.createGain();
      out.gain.value = 0.7;
      out.connect(ac.destination);
    }
    return ac;
  }

  const pianoReady = (async () => {
    try {
      const [{ ChiptuneAudio }, { SampledInstruments, SAMPLE_LIBRARY }] = await Promise.all(
        ['engine', 'samples'].map(f => import(`${PIANO_SITE}src/${f}.js`))
      );
      const engine = new ChiptuneAudio({ volume: 0.6, reverb: 0.22 });
      ac = engine._ensure();
      out = engine.master;
      const g = SAMPLE_LIBRARY.grand;
      const at = b => new URL(b, PIANO_SITE).href;
      const notes = {};
      for (const [m, ls] of Object.entries(g.notes)) notes[m] = ls.filter(l => l.vel >= 0.75);
      sampler = new SampledInstruments(audio, () => out);
      const hit = await sampler.load(
        { ...g, name: 'grand', base: at(g.base), notes, release: { ...g.release, base: at(g.release.base) } },
        { onProgress: (d, n) => setPianoBadge(`載入鋼琴音色 ${d}/${n}`) }
      );
      if (!hit.notes.length) throw new Error('沒有抓到任何樣本');
      setPianoBadge('Salamander Grand Piano V3', 'ready');
    } catch (e) {
      console.warn(e);
      setPianoBadge('離線合成音色（寫譜不受影響）', 'fallback');
    }
  })();

  function pianoNote(p, vel, when, dur) {
    const ctx = audio();
    if (ctx.state === 'suspended') ctx.resume();
    const v = sampler?.playNote('grand', p, { vel, when, dur });
    if (v) return v;
    const st = when ?? ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = 440 * 2 ** ((p - 69) / 12);
    g.gain.setValueAtTime(0, st);
    g.gain.linearRampToValueAtTime(vel * 0.3, st + 0.01);
    o.connect(g).connect(out);
    o.start(st);
    const release = (at = ctx.currentTime) => {
      g.gain.setTargetAtTime(0, at, 0.05);
      try { o.stop(at + 0.4); } catch {}
    };
    if (dur) release(st + dur);
    return { sources: [o], release: () => release() };
  }

  /* ---------- 播放 ---------- */
  function schedule(from, at) {
    const ctx = audio();
    const u = 60 / score.bpm / 4;
    const main = out;
    const bus = out = ctx.createGain();
    bus.connect(main);
    const vs = score.notes
      .filter(n => n.s >= from)
      .map(n => pianoNote(n.p, 0.5 + 0.44 * Math.min(1, n.a), at + (n.s - from) * u, Math.max(0.12, n.d * u)));
    out = main;
    return () => {
      bus.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(() => {
        for (const v of vs) {
          for (const s of v.sources) {
            try { s.stop(); } catch {}
          }
        }
        try { bus.disconnect(); } catch {}
      }, 250);
    };
  }

  async function play() {
    if (player) { player.stop(); return; }
    if (!score || !score.notes.length) return;
    let stopSound = null;
    let timer = 0;
    const me = player = {
      stop() {
        clearTimeout(timer);
        stopSound?.();
        player = null;
        $('playBtn').textContent = '▶ 播放音符';
      },
    };
    $('playBtn').textContent = '■ 停止';
    audio().resume();
    await pianoReady;
    if (player !== me) return;
    stopSound = schedule(0, ac.currentTime + 0.1);
    const endSec = (Math.max(...score.notes.map(n => n.s + n.d)) * 60) / score.bpm / 4 + 0.6;
    timer = setTimeout(me.stop, endSec * 1000);
  }

  /* ---------- 彈琴寫譜 ---------- */
  const bpmNow = () => Math.min(240, Math.max(30, Math.round(+$('bpm').value || 90)));
  const unit = () => 60 / bpmNow() / 4;
  const beatLen = () => 16 / +$('meter').value.split('/')[1];
  const barLen = () => +$('meter').value.split('/')[0] * beatLen();

  function barAt(s) {
    let bar = 0, start = 0;
    for (let l; start + (l = barLens[bar] || barLen()) <= s; bar++) start += l;
    return { bar, start };
  }

  function showPos() {
    const B = beatLen();
    const at = barAt(cursor);
    const bar = at.bar + 1;
    const beat = (cursor - at.start) / B + 1;
    $('pos').textContent = `第 ${bar} 小節・第 ${Number.isInteger(beat) ? beat : beat.toFixed(1)} 拍`;
    $('undoBtn').disabled = !undoStack.length;
  }

  function remember() {
    if (undoStack.length >= MAX_UNDO) undoStack.shift();
    undoStack.push({
      rawNotes: rawNotes.map(n => ({ ...n })),
      origin,
      cursor,
      title: $('title').value,
      bpm: $('bpm').value,
      key: $('key').value,
      grid: $('grid').value,
      meter: $('meter').value,
      barLens,
    });
  }

  function undo() {
    if (working || live || !undoStack.length) return;
    if (player) player.stop();
    const u = undoStack.pop();
    rawNotes = u.rawNotes;
    origin = u.origin;
    cursor = u.cursor;
    $('title').value = u.title;
    $('bpm').value = u.bpm;
    $('key').value = u.key;
    $('grid').value = u.grid;
    $('meter').value = u.meter;
    barLens = u.barLens;
    frames = onsets = null;
    redraw();
  }

  function redraw() {
    if (rawNotes.length) render();
    else { score = null; blankSheet(); saveDraft(); }
    showPos();
  }

  /* ---------- 自動存檔 ---------- */
  // ponytail: 只存最近一份譜；要同時留多份再改成清單
  const DRAFT_KEY = 'piano-score-draft';
  const DRAFT_FIELDS = ['title', 'bpm', 'key', 'grid', 'meter', 'split', 'perLine'];

  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        notes: rawNotes.map(({ id, ...n }) => n),
        origin,
        cursor,
        barLens,
        fields: Object.fromEntries(DRAFT_FIELDS.map(id => [id, $(id).value])),
      }));
      return true;
    } catch { return false; }
  }

  function restoreDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
      if (!d?.notes.length) return;
      if (![...$('meter').options].some(o => o.value === d.fields.meter)) $('meter').add(new Option(d.fields.meter));
      for (const id of DRAFT_FIELDS) $(id).value = d.fields[id];
      rawNotes = d.notes.map(makeNote);
      origin = d.origin;
      cursor = d.cursor;
      barLens = d.barLens;
      labelKeys();
      render();
      setStatus(`已還原上次的「${d.fields.title}」，可以接著寫。`);
    } catch (e) {
      console.error(e);
      setStatus('上次自動存檔的譜讀不回來。', true);
    }
  }

  function heads() {
    if (!score) return [];
    return score.staffs.flatMap((measures, v) => {
      const els = $('paper').querySelectorAll(`.abcjs-note.abcjs-v${v}`);
      return measures.flat().filter(it => it.ps).flatMap((it, i) => {
        const node = els[i];
        if (!node) return [];
        return [...node.querySelectorAll('.abcjs-notehead')]
          .map(el => ({ el, r: el.getBoundingClientRect() }))
          .sort((a, b) => b.r.top + b.r.height / 2 - a.r.top - a.r.height / 2)
          .map((h, j) => ({ ...h, s: it.s, p: it.ps[j], ids: it.noteIds?.[j] || [] }));
      });
    });
  }

  function select(n) {
    selected = n;
    $('delBtn').disabled = !n;
    for (const h of heads()) {
      h.el.classList.toggle('sel', !!n && h.s === n.s && h.p === n.p);
    }
  }

  function deleteSelected() {
    if (!selected || working || live) return;
    if (player) player.stop();
    remember();
    adopt();
    const { s, p, ids } = selected;
    if (ids && ids.length) {
      const drop = new Set(ids);
      rawNotes = rawNotes.filter(n => !drop.has(n.id));
    } else {
      const { grid } = score;
      const u = unit();
      rawNotes = rawNotes.filter(n => n.p !== p || Math.round((n.t - origin) / u / grid) * grid !== s);
    }
    selected = null;
    $('delBtn').disabled = true;
    redraw();
  }

  function clearNotes() {
    if (working || live || !rawNotes.length) return;
    if (player) player.stop();
    remember();
    rawNotes = [];
    origin = null;
    barLens = [];
    cursor = 0;
    chordAt = null;
    frames = onsets = null;
    redraw();
    setStatus('音符已清除，按「復原」可以救回來。');
  }

  function adopt() {
    if (origin !== null) return;
    origin = rawNotes.length ? rawNotes[0].t : 0;
    cursor = rawNotes.length && score ? score.starts[score.bars] : 0;
    frames = onsets = null;
  }

  function addNotes(ns) {
    rawNotes = [...rawNotes, ...ns.map(makeNote)].sort((a, b) => a.t - b.t || a.p - b.p);
    render();
    showPos();
  }

  function moveCursor(d) {
    if (working || live) return;
    adopt();
    cursor = Math.max(0, cursor + d);
    chordAt = null;
    if (rawNotes.length) saveDraft();
    showPos();
  }

  const stepLen = () => +document.querySelector('#vals :checked').value;

  function noteOn(src, p, vel = 0.85, external = false) {
    // If re-striking a note currently sustained by pedal, release the old voice first
    if (sustainedHeld.has(src)) {
      const sh = sustainedHeld.get(src);
      sustainedHeld.delete(src);
      sampler?.setKeyHeld(sh.p, false);
      sh.voice?.release?.(0.12);
      if (live) capture(sh);
    }
    noteOff(src, true);
    if (p < 21 || p > 108) return;
    const first = !held.size;
    sampler?.setKeyHeld(p, true);
    const shouldSound = !(external && localMute);
    const voice = shouldSound ? pianoNote(p, vel) : null;
    const ctx = audio();
    held.set(src, { p, voice, vel, at: ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) });
    paintKeys();

    if ($('kMode').value !== 'step' || working) return;
    remember();
    if (!rawNotes.length && $('key').value === 'auto') $('key').value = '0';
    adopt();
    const len = stepLen();
    if (len % 2) $('grid').value = '1';
    if (first || chordAt === null) {
      chordAt = cursor;
      cursor += len;
    }
    const hand = $('handMode').value === 'auto' ? null : $('handMode').value;
    addNotes([{ p, t: origin + chordAt * unit(), d: len * unit(), a: vel, step: true, hand }]);
  }

  function noteOff(src, forceRelease = false) {
    const h = held.get(src);
    if (!h) return;
    held.delete(src);
    paintKeys();
    if (sustainDown && !forceRelease) {
      sustainedHeld.set(src, h);
      return;
    }
    sampler?.setKeyHeld(h.p, false);
    h.voice?.release?.(0.2);
    if (live) capture(h);
  }

  function setSustainPedal(down) {
    const next = !!down;
    if (sustainDown === next) return;
    sustainDown = next;
    const pill = $('pedalPill');
    if (pill) pill.hidden = !sustainDown;
    if (!sustainDown) releaseSustained();
  }

  function releaseSustained() {
    for (const [src, h] of sustainedHeld) {
      sustainedHeld.delete(src);
      sampler?.setKeyHeld(h.p, false);
      h.voice?.release?.(0.22);
      if (live) capture(h);
    }
  }

  function capture(h) {
    const t = h.at - live.t0;
    const end = ac.currentTime - live.t0;
    if (t < -2 * live.u || end <= 0) return;
    const hand = $('handMode').value === 'auto' ? null : $('handMode').value;
    live.notes.push({ p: h.p, t: Math.max(0, t), d: Math.max(0.05, end - Math.max(0, t)), a: h.vel ?? 0.8, hand });
  }

  function tick(at, accent) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.frequency.value = accent ? 1600 : 1100;
    g.gain.setValueAtTime(0.25, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
    o.connect(g).connect(ac.destination);
    o.start(at);
    o.stop(at + 0.06);
  }

  async function toggleLive() {
    if (live) { stopLive(); return; }
    if (player) player.stop();
    $('liveBtn').disabled = true;
    await audio().resume();
    await pianoReady;
    $('liveBtn').disabled = working;
    if (live || working || document.body.dataset.view === 'practice') return;
    remember();
    adopt();
    const M = barLen();
    const B = beatLen();
    const u = unit();
    const { start: from, bar: fromBar } = barAt(cursor);
    const t0 = ac.currentTime + 0.15 + M * u;
    live = { t0, u, M, from, notes: [], stopSound: score ? schedule(from, t0) : null };
    let next = -M / B;
    const pump = () => {
      for (; t0 + next * B * u < ac.currentTime + 0.5; next++) {
        if (next < 0 || $('click').checked) {
          tick(Math.max(ac.currentTime, t0 + next * B * u), (next * B) % M === 0);
        }
      }
      const s = (ac.currentTime - t0) / u;
      $('pos').textContent = s < 0
        ? `預備拍 ${Math.ceil(-s / B)}`
        : `寫譜中・第 ${fromBar + Math.floor(s / M) + 1} 小節第 ${Math.floor((s % M) / B) + 1} 拍`;
    };
    pump();
    live.timer = setInterval(pump, 100);
    for (const id of LOCKED_LIVE) if ($(id)) $(id).disabled = true;
    $('liveBtn').textContent = '■ 停止寫譜';
    $('liveBtn').classList.add('rec');
  }

  function stopLive() {
    // 踏板還踩著也要先收音，否則延音中的音不會寫進譜
    for (const src of [...held.keys()]) noteOff(src, true);
    releaseSustained();
    const { notes, from, u, M, timer, stopSound } = live;
    clearInterval(timer);
    stopSound?.();
    live = null;
    for (const id of LOCKED_LIVE) if ($(id)) $(id).disabled = false;
    $('playBtn').disabled = !score;
    $('delBtn').disabled = !selected;
    $('liveBtn').textContent = '● 開始寫譜';
    $('liveBtn').classList.remove('rec');
    if (!notes.length) {
      undoStack.pop();
      setStatus('沒有彈到音，譜沒有變。');
      showPos();
      return;
    }
    const end = Math.max(...notes.map(n => n.t + n.d)) / u;
    cursor = from + Math.max(1, Math.ceil((end - 4) / M)) * M;
    addNotes(notes.map(n => ({ ...n, t: origin + from * u + n.t })));
    setStatus(`已寫入 ${notes.length} 個音。`);
  }

  /* ---------- 88 鍵鋼琴 ---------- */
  const keyEls = new Map();
  const splitMarker = document.createElement('div');
  splitMarker.className = 'split-marker';
  splitMarker.setAttribute('aria-hidden', 'true');
  {
    let w = 0;
    for (let p = 21; p <= 108; p++) {
      const el = document.createElement('div');
      const black = [1, 3, 6, 8, 10].includes(p % 12);
      el.className = 'k ' + (black ? 'b' : 'w');
      el.dataset.p = p;
      el.innerHTML = '<b></b><span></span>';
      if (p % 12 === 0) el.lastChild.textContent = 'C' + (p / 12 - 1);
      if (black) el.style.left = `calc(${(w / 52) * 100}% - 0.61%)`;
      else w++;
      keyEls.set(p, el);
      $('keys').append(el);
    }
    $('keys').append(splitMarker);
  }

  function positionSplitMarker() {
    const splitMidi = +$('split').value;
    let whitesBefore = 0;
    for (let p = 21; p < splitMidi; p++) {
      if (![1, 3, 6, 8, 10].includes(p % 12)) whitesBefore++;
    }
    splitMarker.style.left = `calc(${(whitesBefore / 52) * 100}% - 1px)`;
  }

  function paintKeys() {
    const down = new Set([...held.values()].map(h => h.p));
    for (const [p, el] of keyEls) el.classList.toggle('down', down.has(p));
  }

  const baseMidi = () => 12 * (+$('oct').value + 1);

  function labelKeys() {
    const splitMidi = +$('split').value;
    const hm = $('handMode').value;
    for (const el of keyEls.values()) {
      el.firstChild.textContent = '';
      el.firstChild.classList.remove('lh');
    }
    CODES.forEach((c, i) => {
      const p = baseMidi() + i;
      const el = keyEls.get(p);
      if (!el) return;
      el.firstChild.textContent = codeLabel(c);
      const isLH = hm === 'L' || (hm === 'auto' && p < splitMidi);
      if (isLH) el.firstChild.classList.add('lh');
    });
    positionSplitMarker();
    const el = keyEls.get(baseMidi());
    if (el) $('kscroll').scrollLeft = Math.max(0, el.offsetLeft - 8);
  }

  function shiftOctave(delta) {
    const next = Math.max(1, Math.min(5, +$('oct').value + delta));
    if (next === +$('oct').value) return;
    $('oct').value = String(next);
    labelKeys();
  }

  function setMode(mode) {
    if (mode) $('kMode').value = mode;
    const step = $('kMode').value === 'step';
    $('stepUi').hidden = !step;
    $('liveUi').hidden = step;
    $('modeLiveBtn').classList.toggle('active', !step);
    $('modeStepBtn').classList.toggle('active', step);
    $('modeLiveBtn').setAttribute('aria-pressed', String(!step));
    $('modeStepBtn').setAttribute('aria-pressed', String(step));
    chordAt = null;
    $('kHint').textContent = step
      ? '鍵盤下排 Z–M（低音／金字）、上排 Q–]（高音／藍字），共兩個半八度，← / → 鍵快速換八度。可用上方「寫入」強制指定左手低音譜或右手高音譜。'
      : '鍵盤下排 Z–M（左手低音／金字）、上排 Q–]（右手高音／藍字），共兩個半八度，← / → 鍵快速換八度。可雙手同時彈，或切「寫入」分兩次錄左右手。';
  }

  const keyAt = e => +document.elementFromPoint(e.clientX, e.clientY)?.closest('.k')?.dataset.p || 0;

  $('keys').addEventListener('pointerdown', e => {
    if (e.button) return;
    e.preventDefault();
    document.activeElement?.blur?.();
    e.target.releasePointerCapture?.(e.pointerId);
    noteOn('p' + e.pointerId, keyAt(e));
  });
  addEventListener('pointermove', e => {
    const h = held.get('p' + e.pointerId);
    if (!h || $('kMode').value === 'step') return;
    const p = keyAt(e);
    if (p && p !== h.p) noteOn('p' + e.pointerId, p);
  });
  for (const t of ['pointerup', 'pointercancel']) {
    addEventListener(t, e => noteOff('p' + e.pointerId));
  }

  addEventListener('keydown', e => {
    if (document.body.dataset.view === 'practice') return;
    if (e.ctrlKey || e.metaKey || e.altKey ||
      e.target.closest?.('select,textarea,input:not([type=radio],[type=checkbox],[type=range])')) return;
    if (e.code === 'Space' && score && !working && !live) {
      e.preventDefault();
      if (!e.repeat) play();
      return;
    }
    if (e.code === 'Backspace') {
      e.preventDefault();
      if (!e.repeat) selected ? deleteSelected() : undo();
      return;
    }
    if (e.code === 'ArrowLeft') { e.preventDefault(); if (!e.repeat) shiftOctave(-1); return; }
    if (e.code === 'ArrowRight') { e.preventDefault(); if (!e.repeat) shiftOctave(1); return; }
    if (e.code === 'Delete') { deleteSelected(); return; }
    if (e.code === 'Escape') { select(null); return; }
    const i = CODES.indexOf(e.code);
    if (i < 0) return;
    e.preventDefault();
    if (!e.repeat) noteOn(e.code, baseMidi() + i);
  });
  addEventListener('keyup', e => noteOff(e.code));
  // 失焦後收不到 keyup／pointerup，要自己放開；MIDI 的 note-off 仍收得到，不必
  addEventListener('blur', () => {
    for (const src of [...held.keys()]) if (!src.startsWith('midi-')) noteOff(src);
  });

  /* ---------- 範例旋律 ---------- */
  function demoAudio() {
    const bpm = 100;
    const q = 60 / bpm;
    const mel = [60,60,67,67,69,69,67,0,65,65,64,64,62,62,60,0,67,67,65,65,64,64,62,0,67,67,65,65,64,64,62,0];
    const bass = [[48,55],[53,48],[53,55],[55,48],[48,52],[53,55],[48,55],[53,55]];
    const notes = [];
    mel.forEach((p, i) => { if (p) notes.push([p, i * q, mel[i + 1] === 0 ? 2 * q : q, 0.5]); });
    bass.forEach((pr, b) => pr.forEach((p, h) => notes.push([p, (b * 4 + h * 2) * q, 2 * q, 0.35])));
    const len = Math.ceil((mel.length * q + 1.5) * SR);
    const y = new Float32Array(len);
    for (const [p, st, d, a] of notes) {
      const f = 440 * 2 ** ((p - 69) / 12);
      const s0 = Math.floor(st * SR);
      const n = Math.floor((d + 0.4) * SR);
      for (let i = 0; i < n && s0 + i < len; i++) {
        const t = i / SR;
        const env = Math.min(1, t / 0.004) * Math.exp(-t * 2.2) * (t > d ? Math.exp(-(t - d) * 18) : 1);
        y[s0 + i] += a * env * (Math.sin(2 * Math.PI * f * t) + 0.22 * Math.sin(4 * Math.PI * f * t) + 0.08 * Math.sin(6 * Math.PI * f * t));
      }
    }
    const pk = y.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
    for (let i = 0; i < len; i++) y[i] *= 0.8 / pk;
    return y;
  }

  /* ---------- 錄音與 Line-In 輸入裝置 / 電平表 ---------- */
  let rec = null;
  let recTimer = null;
  let vuStream = null;
  let vuRaf = 0;
  let vuAnalyser = null;
  let vuReq = 0; // 等待授權期間若已取消或重按，用來丟棄過期的串流

  function buildAudioConstraints(deviceId = selectedAudioDeviceId) {
    const audioOpts = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    };
    if (deviceId) audioOpts.deviceId = { exact: deviceId };
    return { audio: audioOpts };
  }

  const AUDIO_SELECTS = ['audioInSelect', 'pAudioInSelect'];

  async function refreshAudioInputs() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      // 授權前 deviceId 是空字串，沒辦法選，先不列
      const inputs = list.filter(d => d.kind === 'audioinput' && d.deviceId);
      if (!inputs.some(d => d.deviceId === selectedAudioDeviceId)) selectedAudioDeviceId = '';
      for (const id of AUDIO_SELECTS) {
        $(id).length = 1; // 保留第一項「系統預設」
        $(id).append(...inputs.map((d, i) => new Option(d.label || `音訊輸入裝置 ${i + 1}`, d.deviceId)));
        $(id).value = selectedAudioDeviceId;
      }
      return inputs;
    } catch {
      return [];
    }
  }

  function setSelectedAudioDevice(id) {
    selectedAudioDeviceId = id || '';
    for (const id of AUDIO_SELECTS) $(id).value = selectedAudioDeviceId;
    if (vuStream && !rec) {
      stopInputMonitor();
      toggleInputMonitor();
    }
  }

  function paintVu(fill, buf) {
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = Math.abs(buf[i]);
      if (v > peak) peak = v;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / buf.length);
    const pct = Math.min(100, Math.round(Math.pow(rms * 3.2, 0.72) * 100));
    fill.style.width = `${pct}%`;
    fill.dataset.level = peak > 0.94 ? 'clip' : pct > 72 ? 'hot' : 'ok';
    return { peak, rms };
  }

  function startVuLoop(stream) {
    const ctx = audio();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    vuAnalyser = { analyser, src, buf: new Float32Array(analyser.fftSize) };

    const step = () => {
      if (!vuAnalyser) return;
      vuAnalyser.analyser.getFloatTimeDomainData(vuAnalyser.buf);
      $('vuClip').hidden = paintVu($('vuFill'), vuAnalyser.buf).peak <= 0.94;
      vuRaf = requestAnimationFrame(step);
    };
    vuRaf = requestAnimationFrame(step);
  }

  function stopVuLoop() {
    cancelAnimationFrame(vuRaf);
    vuRaf = 0;
    if (vuAnalyser) {
      try { vuAnalyser.src.disconnect(); } catch {}
      vuAnalyser = null;
    }
    if ($('vuFill')) $('vuFill').style.width = '0%';
    if ($('vuClip')) $('vuClip').hidden = true;
  }

  function stopInputMonitor() {
    vuReq++;
    stopVuLoop();
    if (vuStream) {
      vuStream.getTracks().forEach(t => t.stop());
      vuStream = null;
    }
    if ($('monitorInBtn')) {
      $('monitorInBtn').textContent = '測音量';
      $('monitorInBtn').classList.remove('active');
    }
  }

  async function toggleInputMonitor() {
    if (rec) return;
    if (vuStream) {
      stopInputMonitor();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('此瀏覽器不支援音訊輸入監測。', true);
      return;
    }
    const req = ++vuReq;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(buildAudioConstraints());
      if (req !== vuReq || rec) { stream.getTracks().forEach(t => t.stop()); return; }
      vuStream = stream;
      refreshAudioInputs();
      startVuLoop(vuStream);
      $('monitorInBtn').textContent = '停止測試';
      $('monitorInBtn').classList.add('active');
      setStatus('正在顯示 Line-In / 麥克風即時音量（僅顯示電平，不會產生回音）。');
    } catch {
      setStatus('無法開啟音訊輸入裝置，請確認瀏覽器麥克風權限與連線。', true);
    }
  }

  async function toggleRec() {
    if (rec) { rec.stop(); return; }
    stopInputMonitor();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatus('此瀏覽器不支援直接錄音，請改用「上傳音檔」。', true);
      return;
    }
    let stream;
    $('recBtn').disabled = true; // 等授權時再按一次會開出第二條關不掉的錄音
    try {
      stream = await navigator.mediaDevices.getUserMedia(buildAudioConstraints());
      await refreshAudioInputs();
    } catch (e) {
      setStatus(['NotFoundError', 'OverconstrainedError'].includes(e?.name)
        ? '找不到選定的音訊輸入裝置。可以改選系統預設或「上傳音檔」。'
        : '這裡無法使用音訊輸入。請檢查瀏覽器權限，或先錄好再「上傳音檔」。', true);
      return;
    } finally {
      $('recBtn').disabled = working;
    }
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      stopVuLoop();
      stream.getTracks().forEach(t => t.stop());
      clearInterval(recTimer);
      rec = null;
      for (const id of LOCKED_REC) $(id).disabled = false;
      $('recBtn').textContent = '● 錄音';
      $('recBtn').classList.remove('rec');
      if (!chunks.length) { setStatus('錄音內容是空的，請再試一次。', true); return; }
      try {
        const buf = await new Blob(chunks, { type: chunks[0]?.type }).arrayBuffer();
        newSource('錄音 ' + new Date().toLocaleDateString('zh-TW'));
        transcribe(await decodeToMono(buf), '錄音');
      } catch (e) {
        setStatus('錄音讀取失敗：' + (e.message || e), true);
      }
    };
    try {
      rec.start();
    } catch (e) {
      stream.getTracks().forEach(t => t.stop());
      rec = null;
      setStatus('無法開始錄音：' + (e.message || e), true);
      return;
    }
    stopInputMonitor();
    startVuLoop(stream);
    for (const id of LOCKED_REC) $(id).disabled = true;
    const t0 = Date.now();
    $('recBtn').textContent = '■ 停止';
    $('recBtn').classList.add('rec');
    recTimer = setInterval(() => {
      setStatus(`錄音中… ${((Date.now() - t0) / 1000).toFixed(0)} 秒，彈完按「停止」`);
    }, 250);
    setStatus('錄音中… 0 秒');
  }

  /* ---------- 檔案載入與拖放 ---------- */
  async function handleAudioFile(file) {
    if (!file || working || live) return;
    if (/\.(musicxml|xml|mxl)$/i.test(file.name)) return importMusicXml(file);
    newSource(file.name.replace(/\.[^.]+$/, ''));
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv)$/i.test(file.name);
    sourceMedia = { url: URL.createObjectURL(file), type: isVideo ? 'video' : 'audio', name: file.name };
    setStatus(isVideo ? '正在擷取影片音軌…' : '讀取音檔…');
    try {
      await transcribe(await decodeToMono(await file.arrayBuffer()), file.name);
    } catch {
      setStatus('這個檔案讀不出聲音，請改用 mp3、wav、m4a 或含音軌的 mp4 / mov 影片。', true);
    }
  }

  /* ---------- 匯入 MusicXML ---------- */
  // .mxl 是 zip：從中央目錄找第一個樂譜檔
  async function unzipScore(buf) {
    const v = new DataView(buf);
    let e = buf.byteLength - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('壓縮檔不完整');
    let p = v.getUint32(e + 16, true);
    for (let i = v.getUint16(e + 10, true); i > 0; i--) {
      const nameLen = v.getUint16(p + 28, true);
      const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
      if (/\.(musicxml|xml)$/i.test(name) && !name.startsWith('META-INF/')) {
        const at = v.getUint32(p + 42, true);
        const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
        const data = new Blob([new Uint8Array(buf, from, v.getUint32(p + 20, true))]);
        if (v.getUint16(p + 10, true) === 0) return data.text();
        return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      }
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    throw new Error('壓縮檔裡沒有樂譜');
  }

  function parseMusicXml(text) {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.querySelector('parsererror')) throw new Error('XML 格式有誤');
    if (doc.querySelector('score-timewise')) throw new Error('不支援 score-timewise 格式');
    const val = (el, sel) => el.querySelector(sel)?.textContent.trim();
    const all = [...doc.querySelectorAll('score-partwise > part')];
    const grand = all.find(p => +val(p, 'attributes > staves') >= 2);
    const parts = grand ? [grand] : all.slice(0, 2);
    const warns = new Set();
    if (all.length > parts.length) warns.add('只取鋼琴聲部');
    let bpm = 0, fifths = null, meter = null, graces = 0;
    const bars = [];

    parts.forEach((part, pi) => {
      let div = 1, nominal = 4;
      let endings = null;
      [...part.children].filter(m => m.tagName === 'measure').forEach((m, mi) => {
        const bar = bars[mi] ||= { len: 0, evs: [], fwd: false, back: 0, endings: null };
        let t = 0, last = 0, max = 0;
        for (const el of m.children) {
          if (el.tagName === 'attributes') {
            div = +val(el, 'divisions') || div;
            const f = val(el, 'key > fifths');
            if (f !== undefined) {
              if (fifths === null) fifths = +f;
              else if (fifths !== +f) warns.add('中途轉調只以臨時記號表示');
            }
            const beats = val(el, 'time > beats');
            if (beats) {
              const n = beats.split('+').reduce((a, b) => a + +b, 0);
              const d = +val(el, 'time > beat-type');
              meter ??= `${n}/${d}`;
              nominal = (n * 4) / d;
            }
          } else if (el.tagName === 'backup') {
            t -= +val(el, 'duration') / div;
          } else if (el.tagName === 'forward') {
            t += +val(el, 'duration') / div;
            max = Math.max(max, t);
          } else if (el.tagName === 'direction' || el.tagName === 'sound') {
            const s = el.tagName === 'sound' ? el : el.querySelector('sound');
            let q = +s?.getAttribute('tempo');
            const unit = { half: 2, quarter: 1, eighth: 0.5 }[val(el, 'metronome > beat-unit')];
            if (!q && unit) q = parseFloat(val(el, 'metronome > per-minute')) * unit * (el.querySelector('metronome > beat-unit-dot') ? 1.5 : 1);
            if (q > 0) {
              if (!bpm) bpm = q;
              else if (Math.abs(q - bpm) >= 1) warns.add('中途變速未套用');
            }
            if (['dacapo', 'dalsegno', 'tocoda'].some(a => s?.hasAttribute(a))) warns.add('D.C.／D.S. 反覆未展開');
          } else if (el.tagName === 'barline' && pi === 0) {
            const en = el.querySelector('ending');
            if (en?.getAttribute('type') === 'start') endings = (en.getAttribute('number').match(/\d+/g) || ['1']).map(Number);
            if (endings) bar.endings = endings;
            if (en && en.getAttribute('type') !== 'start') endings = null;
            const r = el.querySelector('repeat');
            if (r?.getAttribute('direction') === 'forward') bar.fwd = true;
            if (r?.getAttribute('direction') === 'backward') bar.back = +r.getAttribute('times') || (bar.endings ? Math.max(...bar.endings) + 1 : 2);
          } else if (el.tagName === 'note') {
            if (el.querySelector('grace')) { graces++; continue; }
            const d = +val(el, 'duration') / div || 0;
            if (!el.querySelector('chord')) { last = t; t += d; max = Math.max(max, t); }
            const at = last;
            const step = val(el, 'pitch > step');
            if (!step || el.querySelector('cue')) continue;
            const ties = [...el.querySelectorAll(':scope > tie')].map(x => x.getAttribute('type'));
            bar.evs.push({
              t: at, d,
              p: 12 * (+val(el, 'pitch > octave') + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[step] + (+val(el, 'pitch > alter') || 0),
              hand: (grand ? +(val(el, 'staff') || 1) : pi + 1) === 1 ? 'R' : 'L',
              tieIn: ties.includes('stop'), tieOut: ties.includes('start'),
            });
          }
        }
        if (endings && pi === 0) bar.endings = endings;
        bar.len = Math.max(bar.len, max || nominal);
      });
    });

    // 展開反覆記號與一、二結尾
    const order = [];
    for (let i = 0, start = 0, pass = 1, inEnd = false; i < bars.length && order.length < 5000;) {
      const b = bars[i];
      if ((b.fwd && i !== start) || (inEnd && !b.endings)) { start = i; pass = 1; }
      inEnd = !!b.endings;
      if (b.endings && !b.endings.includes(pass)) { i++; continue; }
      order.push(b);
      if (b.back && pass < b.back) { pass++; i = start; inEnd = false; continue; }
      i++;
    }

    const notes = new Map();
    const open = new Map(); // 還沒結束的連結線
    let pos = 0;
    for (const b of order) {
      for (const e of b.evs.sort((x, y) => x.t - y.t)) {
        if (e.p < 21 || e.p > 108) { warns.add('略過超出 88 鍵的音'); continue; }
        const at = pos + e.t;
        const k = e.hand + e.p;
        const held = e.tieIn && open.get(k);
        let n;
        if (held && Math.abs(held.startBeat + held.duration - at) < 0.01) {
          n = held;
          n.duration += e.d;
        } else {
          const id = `${k}@${at.toFixed(3)}`;
          n = notes.get(id);
          if (n) n.duration = Math.max(n.duration, e.d);
          else notes.set(id, n = { midi: e.p, startBeat: at, duration: e.d, hand: e.hand });
        }
        if (e.tieOut) open.set(k, n);
        else if (held) open.delete(k);
      }
      pos += b.len;
    }
    if (!notes.size) throw new Error('裡面沒有音符');
    if (graces) warns.add(`略過 ${graces} 個裝飾音`);
    if (order.length !== bars.length) warns.add(`反覆記號已展開（紙本 ${bars.length} 小節 → ${order.length} 小節）`);
    const list = [...notes.values()];
    const fine = list.some(n => [n.startBeat * 2, n.duration * 2].some(x => Math.abs(x - Math.round(x)) > 0.01));
    if (list.some(n => Math.abs(n.startBeat * 4 - Math.round(n.startBeat * 4)) > 0.01)) warns.add('三連音等細節奏已對齊到十六分音符');
    return {
      title: val(doc, 'work > work-title') || val(doc, 'movement-title') || '',
      bpm: Math.min(240, Math.max(30, Math.round(bpm || 90))),
      meter: meter || '4/4',
      fifths: { '-7': 5, 7: -5 }[fifths] ?? fifths ?? 0,
      grid: fine ? 1 : 2,
      barLens: order.map(b => Math.round(b.len * 4)),
      notes: list,
      warns: [...warns],
    };
  }

  async function importMusicXml(file) {
    try {
      const buf = await file.arrayBuffer();
      const zipped = new Uint8Array(buf, 0, Math.min(2, buf.byteLength)).join() === '80,75';
      const utf16 = [254, 255].includes(new Uint8Array(buf)[0]);
      const preset = parseMusicXml(zipped ? await unzipScore(buf) : new TextDecoder(utf16 ? 'utf-16' : 'utf-8').decode(buf));
      preset.title ||= file.name.replace(/\.[^.]+$/, '');
      loadStructuredPreset(preset);
      setStatus(`已匯入「${preset.title}」：${score.bars} 小節、${score.notes.length} 音。${preset.warns.length ? '注意：' + preset.warns.join('；') + '。' : ''}`);
    } catch (e) {
      setStatus(`這個樂譜檔讀不進來（${e.message}）。請改用 MusicXML（.musicxml、.xml、.mxl）。`, true);
    }
  }

  function wireDropzone(el) {
    if (!el) return;
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('dragover'); });
    el.addEventListener('dragleave', e => {
      if (!el.contains(e.relatedTarget)) el.classList.remove('dragover');
    });
    el.addEventListener('drop', e => {
      e.preventDefault();
      el.classList.remove('dragover');
      const f = e.dataTransfer?.files?.[0];
      if (f) handleAudioFile(f);
    });
  }
  wireDropzone($('dropzone'));
  wireDropzone($('sheet'));

  /* ---------- 事件綁定 ---------- */
  $('modeLiveBtn').addEventListener('click', () => setMode('live'));
  $('modeStepBtn').addEventListener('click', () => setMode('step'));
  $('kMode').addEventListener('change', () => setMode());
  $('liveBtn').addEventListener('click', toggleLive);
  $('oct').addEventListener('change', () => { labelKeys(); $('oct').blur(); });
  $('backBtn').addEventListener('click', () => moveCursor(-stepLen()));
  $('restBtn').addEventListener('click', () => moveCursor(stepLen()));
  $('homeBtn').addEventListener('click', () => moveCursor(-Infinity));
  $('undoBtn').addEventListener('click', undo);
  $('clearBtn').addEventListener('click', clearNotes);
  $('delBtn').addEventListener('click', deleteSelected);

  $('paper').addEventListener('click', e => {
    if (working || live) return;
    const near = heads()
      .map(h => ({ ...h, d: Math.hypot(h.r.left + h.r.width / 2 - e.clientX, h.r.top + h.r.height / 2 - e.clientY) }))
      .sort((a, b) => a.d - b.d)[0];
    select(near && near.d <= 14 ? { s: near.s, p: near.p, ids: near.ids } : null);
  });

  $('recBtn').addEventListener('click', toggleRec);
  $('fileIn').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) handleAudioFile(f);
    e.target.value = '';
  });
  $('demoBtn').addEventListener('click', () => {
    newSource('小星星（範例）');
    transcribe(demoAudio(), '範例旋律');
  });

  function applyBpmChange() {
    const clamped = bpmNow();
    $('bpm').value = clamped;
    if (origin !== null && score && score.bpm !== clamped) {
      const k = score.bpm / clamped;
      rawNotes = rawNotes.map(n => ({ ...n, t: origin + (n.t - origin) * k, d: n.d * k }));
    }
    render();
  }
  $('bpm').addEventListener('change', applyBpmChange);
  $('bpmDown').addEventListener('click', () => { $('bpm').value = Math.max(30, bpmNow() - 5); applyBpmChange(); });
  $('bpmUp').addEventListener('click', () => { $('bpm').value = Math.min(240, bpmNow() + 5); applyBpmChange(); });
  $('autoBpm').addEventListener('click', () => {
    if (rawNotes.some(n => n.step)) {
      setStatus('逐音輸入的音值是指定的，不需要估速度，直接改數字就好。');
      return;
    }
    if (rawNotes.length) {
      $('bpm').value = estimateBpm(rawNotes);
      render();
    }
  });

  $('meter').addEventListener('change', () => { barLens = []; showPos(); render(); });
  $('split').addEventListener('change', () => { labelKeys(); render(); });
  $('handMode').addEventListener('change', () => labelKeys());
  for (const id of ['key', 'grid', 'perLine', 'title']) {
    $(id).addEventListener('change', render);
  }
  $('title').addEventListener('input', () => {
    clearTimeout(titleTimer);
    titleTimer = setTimeout(render, 350);
  });

  const updateSensLabel = () => { $('sensVal').textContent = `${Math.round(+$('sens').value * 100)}%`; };
  $('sens').addEventListener('input', updateSensLabel);
  $('sens').addEventListener('change', () => {
    updateSensLabel();
    if (frames) {
      decodeNotes();
      if (rawNotes.length) render();
      else setStatus('這個靈敏度下沒有音符，請調高一點。', true);
    }
  });
  updateSensLabel();

  $('printBtn').addEventListener('click', () => framed ? save(fileBase() + '-列印版.html', printHtml(), 'text/html') : window.print());
  $('xmlBtn').addEventListener('click', () => save(fileBase() + '.musicxml', toMusicXml(score), 'application/vnd.recordare.musicxml+xml'));
  $('midBtn').addEventListener('click', () => save(fileBase() + '.mid', toMidi(score), 'audio/midi'));
  $('playBtn').addEventListener('click', play);

  /* ---------- 空白大譜表與來源重置 ---------- */
  function blankSheet() {
    ABCJS.renderAbc(
      'paper',
      'X:1\nM:4/4\nL:1/4\nK:C\n%%score {RH LH}\nV:RH clef=treble\nV:LH clef=bass\n[V:RH] x4 | x4 | x4 | x4 |\n[V:LH] x4 | x4 | x4 | x4 |\n',
      { responsive: 'resize', staffwidth: 760, paddingleft: 0, paddingright: 4, format: { stretchlast: true } }
    );
    selected = null;
    $('delBtn').disabled = true;
    $('empty').hidden = false;
    $('info').textContent = '';
    for (const id of ['printBtn', 'xmlBtn', 'midBtn', 'playBtn', 'goPracticeBtn']) {
      if ($(id)) $(id).disabled = true;
    }
    for (const fn of scoreListeners) fn(null);
  }

  function newSource(title) {
    if (player) player.stop();
    if (rawNotes.length) remember();
    if (sourceMedia?.url) {
      try { URL.revokeObjectURL(sourceMedia.url); } catch {}
    }
    sourceMedia = null;
    origin = null;
    barLens = [];
    cursor = 0;
    chordAt = null;
    frames = onsets = score = null;
    rawNotes = [];
    $('title').value = title;
    $('key').value = 'auto';
    if (window.ABCJS) blankSheet();
    showPos();
  }

  function loadStructuredPreset(preset) {
    if (working || live) return;
    newSource(preset.title);
    $('bpm').value = preset.bpm;
    const meter = preset.meter || '4/4';
    if (![...$('meter').options].some(o => o.value === meter)) $('meter').add(new Option(meter));
    $('meter').value = meter;
    barLens = preset.barLens || [];
    $('grid').value = String(preset.grid || 2);
    $('key').value = preset.fifths !== undefined ? String(preset.fifths) : 'auto';
    origin = 0;
    const secPerBeat = 60 / preset.bpm;
    rawNotes = preset.notes.map(n => makeNote({
      p: n.midi,
      t: n.startBeat * secPerBeat,
      d: n.duration * secPerBeat,
      a: n.velocity ?? 0.78,
      hand: n.hand || null,
      step: true,
    })).sort((a, b) => a.t - b.t || a.p - b.p);
    render();
    cursor = score ? score.starts[score.bars] : 0;
    saveDraft();
    showPos();
    setStatus(`已載入示範曲：${preset.title}（可直接在五線譜編輯列印，或切換瀑布流循環練琴）`);
  }

  function playPracticeClick(accent = false) {
    const ctx = audio();
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(accent ? 1320 : 880, t);
    o.frequency.exponentialRampToValueAtTime(accent ? 660 : 440, t + 0.025);
    g.gain.setValueAtTime(accent ? 0.16 : 0.09, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.04);
  }

  /* ---------- 統一 Web MIDI（寫譜＋練琴共用，支援 NUX NPK-10 USB/藍牙 MIDI 與 CC64 延音踏板） ---------- */
  function applyLocalMute(muted) {
    localMute = !!muted;
    try { localStorage.setItem('piano-score-local-mute', localMute ? '1' : '0'); } catch {}
    const btn = $('localMuteBtn');
    const txt = $('localMuteText');
    if (btn) {
      btn.classList.toggle('active', localMute);
      btn.setAttribute('aria-pressed', String(localMute));
    }
    if (txt) txt.textContent = localMute ? '電鋼琴發聲（網頁靜音）' : '網頁回播：開';
  }
  {
    let savedMute = false;
    try { savedMute = localStorage.getItem('piano-score-local-mute') === '1'; } catch {}
    applyLocalMute(savedMute);
  }
  $('localMuteBtn')?.addEventListener('click', () => applyLocalMute(!localMute));

  function handleMidi([status, data1, data2]) {
    const cmd = status & 0xf0;
    if (cmd === 0x90 && data2 > 0) {
      const vel = Math.max(0.15, Math.min(1, data2 / 127));
      if (document.body.dataset.view === 'practice') {
        for (const fn of midiListeners) fn({ type: 'noteon', midi: data1, vel });
      } else {
        noteOn(`midi-${data1}`, data1, vel, true);
      }
    } else if (cmd === 0x80 || (cmd === 0x90 && data2 === 0)) {
      // 兩邊都送：按住時切換模式，才不會有一邊卡鍵
      noteOff(`midi-${data1}`);
      for (const fn of midiListeners) fn({ type: 'noteoff', midi: data1 });
    } else if (cmd === 0xb0 && data1 === 64) {
      const down = data2 >= 64;
      setSustainPedal(down);
      for (const fn of midiListeners) fn({ type: 'sustain', down });
    }
  }

  // 斷線後不會再有 note-off／踏板放開
  function releaseMidi() {
    for (const src of [...held.keys()]) if (src.startsWith('midi-')) noteOff(src, true);
    setSustainPedal(false);
    for (const fn of midiListeners) fn({ type: 'reset' });
  }

  async function connectGlobalMIDI() {
    const btn = $('midiConnectBtn');
    const txt = $('midiStatusText');
    if (!navigator.requestMIDIAccess) {
      if (txt) txt.textContent = '此瀏覽器不支援 MIDI';
      return;
    }
    try {
      if (!midiAccessObj) midiAccessObj = await navigator.requestMIDIAccess();
      const bindAll = () => {
        const inputs = [...midiAccessObj.inputs.values()];
        if (inputs.length) {
          btn?.classList.add('connected');
          const name = inputs[0].name || 'MIDI 琴已連線';
          if (txt) txt.textContent = name.length > 16 ? name.slice(0, 15) + '…' : name;
          inputs.forEach(inp => {
            // 藍牙直連時只聽那一邊，避免同一個音收到兩次
            inp.onmidimessage = msg => { if (!bleConnected) handleMidi(msg.data); };
          });
        } else {
          btn?.classList.remove('connected');
          if (txt) txt.textContent = '未偵測到 MIDI 琴';
          if (!bleConnected) releaseMidi();
        }
      };
      bindAll();
      midiAccessObj.onstatechange = bindAll;
    } catch {
      if (txt) txt.textContent = 'MIDI 權限未允許';
    }
  }

  /* ---------- 藍牙直連：macOS 內建藍牙 MIDI 會漏掉某些琴（如 NUX）的琴鍵，改由 Chrome 直接讀 ---------- */
  const BLE_MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
  const BLE_MIDI_IO = '7772e5db-3868-4112-a1a9-f2669d106bf3';
  let bleConnected = false;

  // 封包＝表頭、[時間戳]、狀態、資料…；狀態相同時可省略（running status）
  function parseBleMidi(d) {
    const out = [];
    let status = 0;
    for (let i = 1; i < d.length;) {
      if (d[i] & 0x80) {
        i++;
        if (d[i] & 0x80) {
          const s = d[i++];
          if (s >= 0xf8) continue;
          status = s < 0xf0 ? s : 0;
        }
      }
      if (!status) { // SysEx 等用不到的內容
        while (i < d.length && !(d[i] & 0x80)) i++;
        continue;
      }
      const n = (status & 0xe0) === 0xc0 ? 1 : 2;
      if (i + n > d.length) break;
      out.push([status, ...d.slice(i, i + n)]);
      i += n;
    }
    return out;
  }

  async function connectBlePiano() {
    const btn = $('bleConnectBtn');
    const txt = $('bleStatusText');
    const idle = msg => { btn.classList.remove('connected'); txt.textContent = msg; };
    let device;
    try {
      device = await navigator.bluetooth.requestDevice({ filters: [{ services: [BLE_MIDI_SERVICE] }] });
    } catch (e) {
      if (e.name !== 'NotFoundError') idle('藍牙無法使用'); // NotFoundError＝使用者關掉清單
      return;
    }
    btn.disabled = true;
    txt.textContent = '連線中…';
    device.ongattserverdisconnected = () => {
      bleConnected = false;
      releaseMidi();
      idle('藍牙已斷線，再按重連');
    };
    try {
      const server = await device.gatt.connect();
      const io = await (await server.getPrimaryService(BLE_MIDI_SERVICE)).getCharacteristic(BLE_MIDI_IO);
      io.oncharacteristicvaluechanged = e => {
        const v = e.target.value;
        parseBleMidi(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)).forEach(handleMidi);
      };
      await io.startNotifications();
      bleConnected = true;
      btn.classList.add('connected');
      const name = device.name || '藍牙琴已連線';
      txt.textContent = name.length > 16 ? name.slice(0, 15) + '…' : name;
    } catch {
      device.gatt.disconnect();
      idle('連不上，再按重試');
    } finally {
      btn.disabled = false;
    }
  }

  if (navigator.bluetooth) {
    $('bleConnectBtn').hidden = false;
    $('bleConnectBtn').addEventListener('click', connectBlePiano);
  }
  $('midiConnectBtn')?.addEventListener('click', connectGlobalMIDI);
  $('audioInSelect')?.addEventListener('change', e => setSelectedAudioDevice(e.target.value));
  $('monitorInBtn')?.addEventListener('click', toggleInputMonitor);
  navigator.mediaDevices?.addEventListener?.('devicechange', () => refreshAudioInputs());
  refreshAudioInputs();

  window.__pianoBridge = {
    getScore: () => score,
    getSplit: () => +$('split').value,
    getMedia: () => sourceMedia,
    isLocalMuted: () => localMute,
    getAudioContext: () => audio(),
    setSelectedAudioDevice,
    refreshAudioInputs,
    buildAudioConstraints,
    paintVu,
    playNote: (p, vel, when, dur) => pianoNote(p, vel, when, dur),
    playClick: playPracticeClick,
    resumeAudio: () => audio().resume(),
    stopScorePlay: () => { if (player) player.stop(); if (live) stopLive(); },
    handleFile: f => handleAudioFile(f),
    loadStructuredPreset,
    onScoreChange: fn => { scoreListeners.add(fn); return () => scoreListeners.delete(fn); },
    onStatusChange: fn => { statusListeners.add(fn); return () => statusListeners.delete(fn); },
    onMidiEvent: fn => { midiListeners.add(fn); return () => midiListeners.delete(fn); },
  };

  setMode();
  labelKeys();
  if (window.ABCJS) { blankSheet(); restoreDraft(); }
  else setStatus('畫譜程式沒有載入，請檢查網路後重新整理。', true);
  showPos();
  // 彈到一半就關頁或重新整理：先把這段寫進譜，render 會存檔
  window.addEventListener('pagehide', () => { if (live) stopLive(); });

  window.__test = {
    transcribe,
    demoAudio,
    get score() { return score; },
    toAbc,
    toMusicXml,
    parseMusicXml,
    parseBleMidi,
    toMidi,
    printHtml,
    get rawNotes() { return rawNotes; },
  };
})();
