/* 瀑布流・小節循環練琴模式（與聽音寫鋼琴譜共用 Basic Pitch 與 Salamander Grand V3 音色） */
(() => {
  'use strict';

  const bridge = window.__pianoBridge;
  if (!bridge) return;

  const $ = id => document.getElementById(id);

  const KEYBOARD_START_MIDI = 36; // C2
  const KEYBOARD_END_MIDI = 96;   // C7 (61 keys)
  const NOTE_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const NOTE_FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

  const BLACK_OFFSETS = { 1: -0.34, 3: -0.26, 6: -0.36, 8: -0.31, 10: -0.25 };

  const CHORD_TEMPLATES = [
    { suffix: '',     iv: [0, 4, 7] },
    { suffix: 'm',    iv: [0, 3, 7] },
    { suffix: 'maj7', iv: [0, 4, 7, 11] },
    { suffix: 'm7',   iv: [0, 3, 7, 10] },
    { suffix: '7',    iv: [0, 4, 7, 10] },
    { suffix: 'sus4', iv: [0, 5, 7] },
    { suffix: 'add9', iv: [0, 2, 4, 7] },
    { suffix: 'dim',  iv: [0, 3, 6] },
  ];

  const KBD_TO_MIDI = {
    KeyZ: 48, KeyS: 49, KeyX: 50, KeyD: 51, KeyC: 52, KeyV: 53,
    KeyG: 54, KeyB: 55, KeyH: 56, KeyN: 57, KeyJ: 58, KeyM: 59,
    KeyQ: 60, Digit2: 61, KeyW: 62, Digit3: 63, KeyE: 64, KeyR: 65,
    Digit5: 66, KeyT: 67, Digit6: 68, KeyY: 69, Digit7: 70, KeyU: 71,
    KeyI: 72, Digit9: 73, KeyO: 74, Digit0: 75, KeyP: 76,
  };
  const MIDI_TO_KBD = {};
  for (const [code, m] of Object.entries(KBD_TO_MIDI)) {
    MIDI_TO_KBD[m] = code.replace('Key', '').replace('Digit', '');
  }

  // 每幀呼叫：內容沒變就不碰 DOM
  const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };

  function isBlack(midi) {
    const pc = ((midi % 12) + 12) % 12;
    return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
  }

  function midiToName(midi, flats = true) {
    const oct = Math.floor(midi / 12) - 1;
    const pc = ((midi % 12) + 12) % 12;
    return `${(flats ? NOTE_FLAT : NOTE_SHARP)[pc]}${oct}`;
  }

  function nameToMidi(name) {
    const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name.trim());
    if (!m) return 60;
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    let pc = base[m[1].toUpperCase()];
    if (m[2] === '#') pc += 1;
    if (m[2] === 'b') pc -= 1;
    return (parseInt(m[3], 10) + 1) * 12 + pc;
  }

  function transposeChord(chord, semi, flats = true) {
    if (!chord || !semi) return chord;
    const m = /^([A-G])([#b]?)(.*)$/.exec(chord.trim());
    if (!m) return chord;
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    let pc = base[m[1]];
    if (m[2] === '#') pc += 1;
    if (m[2] === 'b') pc -= 1;
    const npc = ((pc + semi) % 12 + 12) % 12;
    const names = flats ? NOTE_FLAT : NOTE_SHARP;
    return `${names[npc]}${m[3]}`;
  }

  function classifyChordFromNotes(notes, flats = false) {
    if (!notes || !notes.length) return '—';
    const chroma = new Float32Array(12);
    let lowestMidi = 999;
    for (const n of notes) {
      const pc = ((n.midi % 12) + 12) % 12;
      const weight = (n.hand === 'L' ? 1.5 : 1.0) * Math.max(0.5, Math.min(2, n.duration));
      chroma[pc] += weight;
      if (n.midi < lowestMidi) lowestMidi = n.midi;
    }
    const bassPc = lowestMidi < 999 ? ((lowestMidi % 12) + 12) % 12 : -1;
    const norm = Math.hypot(...chroma) || 1;
    const c = Array.from(chroma, v => v / norm);
    const names = flats ? NOTE_FLAT : NOTE_SHARP;

    let bestScore = -Infinity;
    let bestLabel = names[bassPc >= 0 ? bassPc : 0];
    for (let root = 0; root < 12; root++) {
      for (const tpl of CHORD_TEMPLATES) {
        let dot = 0;
        for (const iv of tpl.iv) {
          const pc = (root + iv) % 12;
          dot += c[pc] * (iv === 0 ? 1.25 : 1.0);
        }
        const bassBonus = root === bassPc ? 0.14 : 0;
        const simpleBonus = tpl.iv.length === 3 ? 0.04 : 0;
        const sc = dot / Math.sqrt(tpl.iv.length) + bassBonus + simpleBonus;
        if (sc > bestScore) {
          bestScore = sc;
          bestLabel = `${names[root]}${tpl.suffix}`;
        }
      }
    }
    return bestLabel;
  }

  function autoFinger(midi, hand) {
    if (hand === 'L') {
      if (midi <= 45) return 5;
      if (midi <= 51) return 3;
      if (midi <= 56) return 2;
      return 1;
    }
    if (midi <= 64) return 1;
    if (midi <= 69) return 2;
    if (midi <= 74) return 3;
    if (midi <= 79) return 4;
    return 5;
  }

  /* ---------- Built-in Curated Presets (Load directly into BOTH Sheet Music & Practice Mode) ---------- */
  function mkNote(measure, beat, pitches, duration, hand, finger = null, velocity = 0.78) {
    const list = Array.isArray(pitches) ? pitches : [pitches];
    const fingers = Array.isArray(finger) ? finger : list.map(() => finger);
    const startBeat = (measure - 1) * 4 + beat;
    return list.map((p, idx) => ({
      id: `${measure}-${beat}-${hand}-${p}-${idx}`,
      midi: typeof p === 'number' ? p : nameToMidi(p),
      startBeat,
      duration,
      measure,
      hand,
      finger: fingers[idx] ?? null,
      velocity,
    }));
  }

  const PRESETS = {
    mcml: {
      id: 'mcml',
      title: 'Merry Christmas Mr. Lawrence',
      bpm: 96,
      meter: '4/4',
      grid: 2,
      fifths: -4, // F minor / Ab major
      preferFlats: true,
      easyTranspose: -3,
      easyTransposeLabel: '簡易調 Dm (-3)',
      measures: [
        { number: 1,  chord: 'Dbmaj7', section: 'Intro',   tip: '右手保持輕盈鐘聲顆粒感，左手緩緩鋪陳低音五度' },
        { number: 2,  chord: 'Eb6',    section: 'Intro',   tip: '最高音從 F5 落到 Eb5，注意指法流暢切換' },
        { number: 3,  chord: 'Fm9',    section: 'Intro',   tip: '左手 F2→C3→G3 展開九和弦色彩，踩半踏板避免混濁' },
        { number: 4,  chord: 'Cm7',    section: 'Intro',   tip: '高音推上 G5 製造懸浮張力，準備進入主旋律' },
        { number: 5,  chord: 'Dbmaj7', section: 'Theme A', tip: '主旋律浮現：右手加強頂音，左手八分音符穩定流動' },
        { number: 6,  chord: 'Eb',     section: 'Theme A', tip: '左手跨度較寬，可切「只練左手」循環 70% 速度' },
        { number: 7,  chord: 'Fm7',    section: 'Theme A', tip: '右手在 F5→Eb5→C5 帶出微弱漸強，保持呼吸感' },
        { number: 8,  chord: 'Cm7',    section: 'Theme A', tip: '尾音輕收於 Eb5，為副歌高潮蓄力' },
        { number: 9,  chord: 'Dbmaj7', section: 'Climax',  tip: '經典高潮 Ab5-G5-Eb5-F5！右手自然落鍵切忌僵硬' },
        { number: 10, chord: 'Eb',     section: 'Climax',  tip: '中音區 Eb5-C5-Bb4-C5 回應樂句，音量收斂成對話感' },
        { number: 11, chord: 'Fm7',    section: 'Climax',  tip: '再次推高 Ab5，左手 F2→C3→Ab3 撐起寬廣共鳴' },
        { number: 12, chord: 'Cm7',    section: 'Climax',  tip: 'G5 順勢下行至 C5，注意第三拍切分節奏' },
        { number: 13, chord: 'Dbmaj7', section: 'Outro',   tip: '重複主樂句但轉柔（mp），像雪景漸緩' },
        { number: 14, chord: 'Eb',     section: 'Outro',   tip: '右手尾端輕接 Eb5，自然滑入下屬小和弦' },
        { number: 15, chord: 'Bbm7',   section: 'Outro',   tip: '色彩轉暗沉的 Bbm7，右手柔和下行收束' },
        { number: 16, chord: 'Fm9',    section: 'Outro',   tip: '最終落回 F 小調九和弦，讓餘韻自然消散' },
      ],
      notes: [
        ...mkNote(1, 0, 'Db3', 2, 'L', 5, 0.62), ...mkNote(1, 0.5, 'Ab3', 1.5, 'L', 2, 0.56), ...mkNote(1, 1.5, 'Eb4', 1, 'L', 1, 0.52),
        ...mkNote(1, 2, 'Db3', 2, 'L', 5, 0.58), ...mkNote(1, 2.5, 'Ab3', 1.5, 'L', 2, 0.54),
        ...mkNote(1, 0, 'C5', 0.5, 'R', 2, 0.76), ...mkNote(1, 0.5, 'Bb4', 0.5, 'R', 1, 0.68), ...mkNote(1, 1, 'C5', 0.5, 'R', 2, 0.74), ...mkNote(1, 1.5, 'F5', 0.5, 'R', 5, 0.84),
        ...mkNote(1, 2, 'C5', 0.5, 'R', 2, 0.74), ...mkNote(1, 2.5, 'Bb4', 0.5, 'R', 1, 0.66), ...mkNote(1, 3, 'C5', 0.5, 'R', 2, 0.72), ...mkNote(1, 3.5, 'F5', 0.5, 'R', 5, 0.82),

        ...mkNote(2, 0, 'Eb3', 2, 'L', 5, 0.62), ...mkNote(2, 0.5, 'Bb3', 1.5, 'L', 2, 0.56), ...mkNote(2, 1.5, 'F4', 1, 'L', 1, 0.52),
        ...mkNote(2, 2, 'Eb3', 2, 'L', 5, 0.58), ...mkNote(2, 2.5, 'Bb3', 1.5, 'L', 2, 0.54),
        ...mkNote(2, 0, 'C5', 0.5, 'R', 2, 0.75), ...mkNote(2, 0.5, 'Bb4', 0.5, 'R', 1, 0.67), ...mkNote(2, 1, 'C5', 0.5, 'R', 2, 0.73), ...mkNote(2, 1.5, 'Eb5', 0.5, 'R', 4, 0.82),
        ...mkNote(2, 2, 'C5', 0.5, 'R', 2, 0.73), ...mkNote(2, 2.5, 'Bb4', 0.5, 'R', 1, 0.65), ...mkNote(2, 3, 'C5', 0.5, 'R', 2, 0.71), ...mkNote(2, 3.5, 'Eb5', 0.5, 'R', 4, 0.80),

        ...mkNote(3, 0, 'F2', 2, 'L', 5, 0.65), ...mkNote(3, 0.5, 'C3', 1.5, 'L', 2, 0.58), ...mkNote(3, 1, 'G3', 1, 'L', 1, 0.55),
        ...mkNote(3, 2, 'F2', 2, 'L', 5, 0.60), ...mkNote(3, 2.5, 'C3', 1.5, 'L', 2, 0.56), ...mkNote(3, 3, 'Ab3', 1, 'L', 1, 0.54),
        ...mkNote(3, 0, 'C5', 0.5, 'R', 2, 0.78), ...mkNote(3, 0.5, 'Bb4', 0.5, 'R', 1, 0.70), ...mkNote(3, 1, 'C5', 0.5, 'R', 2, 0.76), ...mkNote(3, 1.5, 'F5', 0.5, 'R', 5, 0.86),
        ...mkNote(3, 2, 'C5', 0.5, 'R', 2, 0.76), ...mkNote(3, 2.5, 'Bb4', 0.5, 'R', 1, 0.68), ...mkNote(3, 3, 'C5', 0.5, 'R', 2, 0.74), ...mkNote(3, 3.5, 'F5', 0.5, 'R', 5, 0.84),

        ...mkNote(4, 0, 'C3', 2, 'L', 5, 0.62), ...mkNote(4, 0.5, 'G3', 1.5, 'L', 2, 0.56), ...mkNote(4, 1, 'Bb3', 1, 'L', 1, 0.54),
        ...mkNote(4, 2, 'C3', 2, 'L', 5, 0.58), ...mkNote(4, 2.5, 'G3', 1.5, 'L', 2, 0.54),
        ...mkNote(4, 0, 'C5', 0.5, 'R', 2, 0.76), ...mkNote(4, 0.5, 'Bb4', 0.5, 'R', 1, 0.68), ...mkNote(4, 1, 'C5', 0.5, 'R', 2, 0.74), ...mkNote(4, 1.5, 'G5', 0.5, 'R', 5, 0.86),
        ...mkNote(4, 2, 'C5', 0.5, 'R', 2, 0.74), ...mkNote(4, 2.5, 'Bb4', 0.5, 'R', 1, 0.66), ...mkNote(4, 3, 'C5', 0.5, 'R', 2, 0.72), ...mkNote(4, 3.5, 'Eb5', 0.5, 'R', 4, 0.78),

        ...mkNote(5, 0, 'Db2', 1.5, 'L', 5, 0.70), ...mkNote(5, 0.5, 'Ab2', 1, 'L', 3, 0.62), ...mkNote(5, 1, 'F3', 1, 'L', 1, 0.60),
        ...mkNote(5, 2, 'Ab2', 1, 'L', 3, 0.60), ...mkNote(5, 2.5, 'Db3', 1, 'L', 2, 0.58), ...mkNote(5, 3, 'F3', 1, 'L', 1, 0.60),
        ...mkNote(5, 0, ['F4', 'C5'], 0.5, 'R', [1, 3], 0.80), ...mkNote(5, 0.5, 'Bb4', 0.5, 'R', 2, 0.72), ...mkNote(5, 1, 'C5', 0.5, 'R', 3, 0.78),
        ...mkNote(5, 1.5, ['Ab4', 'F5'], 1.5, 'R', [1, 5], 0.88), ...mkNote(5, 3, 'Eb5', 0.5, 'R', 4, 0.78), ...mkNote(5, 3.5, 'C5', 0.5, 'R', 2, 0.74),

        ...mkNote(6, 0, 'Eb2', 1.5, 'L', 5, 0.70), ...mkNote(6, 0.5, 'Bb2', 1, 'L', 3, 0.62), ...mkNote(6, 1, 'G3', 1, 'L', 1, 0.60),
        ...mkNote(6, 2, 'Bb2', 1, 'L', 3, 0.60), ...mkNote(6, 2.5, 'Eb3', 1, 'L', 2, 0.58), ...mkNote(6, 3, 'G3', 1, 'L', 1, 0.60),
        ...mkNote(6, 0, ['G4', 'C5'], 0.5, 'R', [1, 3], 0.78), ...mkNote(6, 0.5, 'Bb4', 0.5, 'R', 2, 0.70), ...mkNote(6, 1, 'C5', 0.5, 'R', 3, 0.76),
        ...mkNote(6, 1.5, ['G4', 'Eb5'], 1.5, 'R', [1, 5], 0.86), ...mkNote(6, 3, 'C5', 0.5, 'R', 3, 0.76), ...mkNote(6, 3.5, 'Bb4', 0.5, 'R', 2, 0.72),

        ...mkNote(7, 0, 'F2', 1.5, 'L', 5, 0.72), ...mkNote(7, 0.5, 'C3', 1, 'L', 3, 0.64), ...mkNote(7, 1, 'Ab3', 1, 'L', 1, 0.62),
        ...mkNote(7, 2, 'C3', 1, 'L', 3, 0.62), ...mkNote(7, 2.5, 'F3', 1, 'L', 2, 0.60), ...mkNote(7, 3, 'Ab3', 1, 'L', 1, 0.60),
        ...mkNote(7, 0, ['Ab4', 'C5'], 0.5, 'R', [1, 3], 0.80), ...mkNote(7, 0.5, 'Bb4', 0.5, 'R', 2, 0.72), ...mkNote(7, 1, 'C5', 0.5, 'R', 3, 0.78),
        ...mkNote(7, 1.5, ['Ab4', 'F5'], 1, 'R', [1, 5], 0.88), ...mkNote(7, 2.5, 'Eb5', 0.5, 'R', 4, 0.80), ...mkNote(7, 3, 'C5', 0.5, 'R', 2, 0.76), ...mkNote(7, 3.5, 'Bb4', 0.5, 'R', 1, 0.72),

        ...mkNote(8, 0, 'C2', 1.5, 'L', 5, 0.68), ...mkNote(8, 0.5, 'G2', 1, 'L', 3, 0.62), ...mkNote(8, 1, 'Eb3', 1, 'L', 1, 0.60),
        ...mkNote(8, 2, 'G2', 1, 'L', 3, 0.60), ...mkNote(8, 2.5, 'Bb2', 1, 'L', 2, 0.58), ...mkNote(8, 3, 'Eb3', 1, 'L', 1, 0.58),
        ...mkNote(8, 0, ['G4', 'C5'], 1, 'R', [1, 3], 0.80), ...mkNote(8, 1, 'Bb4', 0.5, 'R', 2, 0.74),
        ...mkNote(8, 1.5, ['G4', 'G5'], 1.5, 'R', [1, 5], 0.86), ...mkNote(8, 3, 'F5', 0.5, 'R', 4, 0.80), ...mkNote(8, 3.5, 'Eb5', 0.5, 'R', 3, 0.78),

        ...mkNote(9, 0, 'Db2', 1, 'L', 5, 0.78), ...mkNote(9, 0.5, 'Ab2', 1, 'L', 3, 0.68), ...mkNote(9, 1, 'F3', 1, 'L', 1, 0.66), ...mkNote(9, 1.5, 'Ab3', 1, 'L', 1, 0.62),
        ...mkNote(9, 2, 'Db3', 1, 'L', 4, 0.68), ...mkNote(9, 2.5, 'Ab3', 1, 'L', 2, 0.64), ...mkNote(9, 3, 'C4', 1, 'L', 1, 0.64),
        ...mkNote(9, 0, ['Ab4', 'Ab5'], 1.5, 'R', [1, 5], 0.92), ...mkNote(9, 1.5, ['G4', 'G5'], 0.5, 'R', [1, 4], 0.86),
        ...mkNote(9, 2, ['Eb4', 'Eb5'], 1, 'R', [1, 3], 0.84), ...mkNote(9, 3, ['F4', 'F5'], 1, 'R', [1, 4], 0.88),

        ...mkNote(10, 0, 'Eb2', 1, 'L', 5, 0.76), ...mkNote(10, 0.5, 'Bb2', 1, 'L', 3, 0.66), ...mkNote(10, 1, 'G3', 1, 'L', 1, 0.64), ...mkNote(10, 1.5, 'Bb3', 1, 'L', 1, 0.60),
        ...mkNote(10, 2, 'Eb3', 1, 'L', 4, 0.66), ...mkNote(10, 2.5, 'Bb3', 1, 'L', 2, 0.62), ...mkNote(10, 3, 'G3', 1, 'L', 1, 0.60),
        ...mkNote(10, 0, ['G4', 'Eb5'], 1.5, 'R', [1, 5], 0.88), ...mkNote(10, 1.5, 'C5', 0.5, 'R', 3, 0.80),
        ...mkNote(10, 2, ['G4', 'Bb4'], 1, 'R', [1, 2], 0.78), ...mkNote(10, 3, ['G4', 'C5'], 1, 'R', [1, 3], 0.82),

        ...mkNote(11, 0, 'F2', 1, 'L', 5, 0.80), ...mkNote(11, 0.5, 'C3', 1, 'L', 3, 0.70), ...mkNote(11, 1, 'Ab3', 1, 'L', 1, 0.68), ...mkNote(11, 1.5, 'C4', 1, 'L', 1, 0.64),
        ...mkNote(11, 2, 'F3', 1, 'L', 4, 0.70), ...mkNote(11, 2.5, 'Ab3', 1, 'L', 2, 0.66), ...mkNote(11, 3, 'Eb4', 1, 'L', 1, 0.64),
        ...mkNote(11, 0, ['Ab4', 'Ab5'], 1.5, 'R', [1, 5], 0.94), ...mkNote(11, 1.5, ['G4', 'G5'], 0.5, 'R', [1, 4], 0.88),
        ...mkNote(11, 2, ['Eb4', 'Eb5'], 1, 'R', [1, 3], 0.86), ...mkNote(11, 3, ['F4', 'F5'], 1, 'R', [1, 4], 0.90),

        ...mkNote(12, 0, 'C2', 1, 'L', 5, 0.76), ...mkNote(12, 0.5, 'G2', 1, 'L', 3, 0.66), ...mkNote(12, 1, 'Eb3', 1, 'L', 1, 0.64),
        ...mkNote(12, 2, 'G2', 1, 'L', 3, 0.62), ...mkNote(12, 2.5, 'C3', 1, 'L', 2, 0.60), ...mkNote(12, 3, 'G3', 1, 'L', 1, 0.60),
        ...mkNote(12, 0, ['Bb4', 'G5'], 1.5, 'R', [1, 5], 0.88), ...mkNote(12, 1.5, 'Eb5', 0.5, 'R', 3, 0.82), ...mkNote(12, 2, ['G4', 'C5'], 2, 'R', [1, 2], 0.80),

        ...mkNote(13, 0, 'Db2', 2, 'L', 5, 0.64), ...mkNote(13, 0.5, 'Ab2', 1.5, 'L', 3, 0.56), ...mkNote(13, 1, 'F3', 1.5, 'L', 1, 0.54),
        ...mkNote(13, 2, 'Ab2', 2, 'L', 3, 0.56), ...mkNote(13, 3, 'C4', 1, 'L', 1, 0.52),
        ...mkNote(13, 0, 'Ab5', 1.5, 'R', 5, 0.78), ...mkNote(13, 1.5, 'G5', 0.5, 'R', 4, 0.72), ...mkNote(13, 2, 'Eb5', 1, 'R', 2, 0.70), ...mkNote(13, 3, 'F5', 1, 'R', 3, 0.74),

        ...mkNote(14, 0, 'Eb2', 2, 'L', 5, 0.62), ...mkNote(14, 0.5, 'Bb2', 1.5, 'L', 3, 0.54), ...mkNote(14, 1, 'G3', 1.5, 'L', 1, 0.52), ...mkNote(14, 2, 'Bb2', 2, 'L', 3, 0.54),
        ...mkNote(14, 0, 'Eb5', 1.5, 'R', 4, 0.74), ...mkNote(14, 1.5, 'C5', 0.5, 'R', 2, 0.68), ...mkNote(14, 2, 'Bb4', 1, 'R', 1, 0.66),
        ...mkNote(14, 3, 'C5', 0.5, 'R', 2, 0.68), ...mkNote(14, 3.5, 'Eb5', 0.5, 'R', 4, 0.72),

        ...mkNote(15, 0, 'Bb2', 2, 'L', 5, 0.62), ...mkNote(15, 0.5, 'F3', 1.5, 'L', 2, 0.54), ...mkNote(15, 1, 'Ab3', 1.5, 'L', 1, 0.52), ...mkNote(15, 2, 'Db3', 2, 'L', 3, 0.54),
        ...mkNote(15, 0, 'F5', 1.5, 'R', 5, 0.74), ...mkNote(15, 1.5, 'Eb5', 0.5, 'R', 4, 0.68), ...mkNote(15, 2, 'C5', 1, 'R', 2, 0.66), ...mkNote(15, 3, 'Bb4', 1, 'R', 1, 0.64),

        ...mkNote(16, 0, 'F2', 4, 'L', 5, 0.64), ...mkNote(16, 0.5, 'C3', 3.5, 'L', 2, 0.56), ...mkNote(16, 1, 'G3', 3, 'L', 1, 0.52),
        ...mkNote(16, 0, ['Ab4', 'C5'], 2, 'R', [1, 3], 0.72), ...mkNote(16, 2, ['G4', 'C5', 'F5'], 2, 'R', [1, 2, 5], 0.68),
      ],
    },

    canon: {
      id: 'canon',
      title: 'Canon in D — Arpeggio Study',
      bpm: 84,
      meter: '4/4',
      grid: 2,
      fifths: 2, // D major
      preferFlats: false,
      easyTranspose: -2,
      easyTransposeLabel: '簡易調 C (-2)',
      measures: [
        { number: 1, chord: 'D',   section: 'Theme', tip: '右手高音 F#5 輕柔落下，左手 D2→A2→F#3 均勻分解' },
        { number: 2, chord: 'A',   section: 'Theme', tip: '主音平滑銜接 E5，左手 A2→E3→C#4' },
        { number: 3, chord: 'Bm',  section: 'Theme', tip: '轉入關係小調 Bm，音色稍微內斂' },
        { number: 4, chord: 'F#m', section: 'Theme', tip: 'C#5 保持穩定拍點，準備下行至 G' },
        { number: 5, chord: 'G',   section: 'Var.',  tip: '進入八分音符流動，右手 1-2-3-5 指法展開' },
        { number: 6, chord: 'D',   section: 'Var.',  tip: '回到主和弦 D，注意雙手八分音符對齊' },
        { number: 7, chord: 'G',   section: 'Var.',  tip: '上行旋律漸強，推向最後屬和弦' },
        { number: 8, chord: 'A7',  section: 'End',   tip: 'A7 屬七導音收束，順暢循環回第一小節' },
      ],
      notes: [
        ...mkNote(1, 0, 'D2', 1, 'L', 5, 0.68), ...mkNote(1, 1, 'A2', 1, 'L', 2, 0.60), ...mkNote(1, 2, 'F#3', 1, 'L', 1, 0.58), ...mkNote(1, 3, 'A2', 1, 'L', 2, 0.56),
        ...mkNote(1, 0, ['A4', 'F#5'], 2, 'R', [1, 5], 0.80), ...mkNote(1, 2, 'D5', 1, 'R', 3, 0.74), ...mkNote(1, 3, 'F#5', 1, 'R', 5, 0.76),
        ...mkNote(2, 0, 'A2', 1, 'L', 5, 0.68), ...mkNote(2, 1, 'E3', 1, 'L', 2, 0.60), ...mkNote(2, 2, 'C#4', 1, 'L', 1, 0.58), ...mkNote(2, 3, 'E3', 1, 'L', 2, 0.56),
        ...mkNote(2, 0, ['A4', 'E5'], 2, 'R', [1, 4], 0.80), ...mkNote(2, 2, 'C#5', 1, 'R', 2, 0.74), ...mkNote(2, 3, 'E5', 1, 'R', 4, 0.76),
        ...mkNote(3, 0, 'B2', 1, 'L', 5, 0.68), ...mkNote(3, 1, 'F#3', 1, 'L', 2, 0.60), ...mkNote(3, 2, 'D4', 1, 'L', 1, 0.58), ...mkNote(3, 3, 'F#3', 1, 'L', 2, 0.56),
        ...mkNote(3, 0, ['F#4', 'D5'], 2, 'R', [1, 4], 0.78), ...mkNote(3, 2, 'B4', 1, 'R', 2, 0.72), ...mkNote(3, 3, 'D5', 1, 'R', 4, 0.74),
        ...mkNote(4, 0, 'F#2', 1, 'L', 5, 0.68), ...mkNote(4, 1, 'C#3', 1, 'L', 2, 0.60), ...mkNote(4, 2, 'A3', 1, 'L', 1, 0.58), ...mkNote(4, 3, 'C#3', 1, 'L', 2, 0.56),
        ...mkNote(4, 0, ['F#4', 'C#5'], 2, 'R', [1, 4], 0.78), ...mkNote(4, 2, 'A4', 1, 'R', 2, 0.72), ...mkNote(4, 3, 'C#5', 1, 'R', 4, 0.74),
        ...mkNote(5, 0, 'G2', 1, 'L', 5, 0.68), ...mkNote(5, 1, 'D3', 1, 'L', 2, 0.60), ...mkNote(5, 2, 'B3', 1, 'L', 1, 0.58), ...mkNote(5, 3, 'D3', 1, 'L', 2, 0.56),
        ...mkNote(5, 0, 'B4', 0.5, 'R', 2, 0.76), ...mkNote(5, 0.5, 'G4', 0.5, 'R', 1, 0.70), ...mkNote(5, 1, 'B4', 0.5, 'R', 2, 0.74), ...mkNote(5, 1.5, 'D5', 0.5, 'R', 4, 0.80),
        ...mkNote(5, 2, 'G5', 1, 'R', 5, 0.84), ...mkNote(5, 3, 'F#5', 0.5, 'R', 4, 0.78), ...mkNote(5, 3.5, 'E5', 0.5, 'R', 3, 0.76),
        ...mkNote(6, 0, 'D2', 1, 'L', 5, 0.68), ...mkNote(6, 1, 'A2', 1, 'L', 2, 0.60), ...mkNote(6, 2, 'F#3', 1, 'L', 1, 0.58), ...mkNote(6, 3, 'A2', 1, 'L', 2, 0.56),
        ...mkNote(6, 0, 'F#5', 1, 'R', 4, 0.82), ...mkNote(6, 1, 'D5', 0.5, 'R', 2, 0.74), ...mkNote(6, 1.5, 'A4', 0.5, 'R', 1, 0.70),
        ...mkNote(6, 2, 'D5', 1, 'R', 2, 0.78), ...mkNote(6, 3, 'E5', 0.5, 'R', 3, 0.76), ...mkNote(6, 3.5, 'F#5', 0.5, 'R', 4, 0.80),
        ...mkNote(7, 0, 'G2', 1, 'L', 5, 0.70), ...mkNote(7, 1, 'D3', 1, 'L', 2, 0.62), ...mkNote(7, 2, 'B3', 1, 'L', 1, 0.60), ...mkNote(7, 3, 'D3', 1, 'L', 2, 0.58),
        ...mkNote(7, 0, 'G5', 0.5, 'R', 5, 0.84), ...mkNote(7, 0.5, 'D5', 0.5, 'R', 2, 0.74), ...mkNote(7, 1, 'B4', 0.5, 'R', 1, 0.72), ...mkNote(7, 1.5, 'D5', 0.5, 'R', 2, 0.76),
        ...mkNote(7, 2, 'G5', 1, 'R', 5, 0.86), ...mkNote(7, 3, 'F#5', 0.5, 'R', 4, 0.80), ...mkNote(7, 3.5, 'G5', 0.5, 'R', 5, 0.82),
        ...mkNote(8, 0, 'A2', 1, 'L', 5, 0.70), ...mkNote(8, 1, 'E3', 1, 'L', 2, 0.62), ...mkNote(8, 2, 'G3', 1, 'L', 1, 0.60), ...mkNote(8, 3, 'C#4', 1, 'L', 1, 0.58),
        ...mkNote(8, 0, ['C#5', 'A5'], 1.5, 'R', [1, 5], 0.86), ...mkNote(8, 1.5, 'G5', 0.5, 'R', 4, 0.80),
        ...mkNote(8, 2, 'E5', 1, 'R', 2, 0.78), ...mkNote(8, 3, 'G5', 0.5, 'R', 4, 0.78), ...mkNote(8, 3.5, 'E5', 0.5, 'R', 2, 0.76),
      ],
    },
  };

  /* ---------- Key Layout Geometry ---------- */
  function computeLayout() {
    let whites = 0;
    for (let m = KEYBOARD_START_MIDI; m <= KEYBOARD_END_MIDI; m++) {
      if (!isBlack(m)) whites++;
    }
    const whiteW = 1 / whites;
    const blackW = whiteW * 0.62;
    const keys = new Map();
    let wi = 0;
    for (let m = KEYBOARD_START_MIDI; m <= KEYBOARD_END_MIDI; m++) {
      if (!isBlack(m)) {
        keys.set(m, { midi: m, black: false, xNorm: wi * whiteW, wNorm: whiteW });
        wi++;
      } else {
        const off = BLACK_OFFSETS[((m % 12) + 12) % 12] ?? -0.31;
        keys.set(m, { midi: m, black: true, xNorm: wi * whiteW + whiteW * off, wNorm: blackW });
      }
    }
    return { keys };
  }

  /* ---------- Adapter: piano-score `score` -> Practice Song ---------- */
  let activePresetId = null;

  function barIndex(barBeats, beat) {
    let i = 0;
    while (i < barBeats.length - 2 && barBeats[i + 1] <= beat) i++;
    return i;
  }

  function scoreToPracticeSong(sc) {
    if (!sc || !sc.notes || !sc.notes.length) return null;
    const split = bridge.getSplit();
    const beatsPerBar = sc.M / 4; // e.g., 4 for 4/4, 3 for 3/4, 3 for 6/8
    const barBeats = sc.starts.map(s => s / 4); // 各小節起拍，最後一項是終點（小節可以不等長）
    const preferFlats = sc.fifths < 0;
    const presetMeta = activePresetId && PRESETS[activePresetId] && PRESETS[activePresetId].title === sc.title
      ? PRESETS[activePresetId]
      : null;

    // Map optional finger lookup from preset when titles match
    const fingerLookup = new Map();
    if (presetMeta) {
      for (const pn of presetMeta.notes) {
        fingerLookup.set(`${Math.round(pn.startBeat * 4)}:${pn.midi}`, pn.finger);
      }
    }

    const notes = sc.notes.map((n, idx) => {
      const hand = n.hand ? n.hand : (n.p >= split ? 'R' : 'L');
      const startBeat = n.s / 4;
      const duration = Math.max(0.25, n.d / 4);
      const measure = barIndex(barBeats, startBeat) + 1;
      const finger = fingerLookup.get(`${n.s}:${n.p}`) ?? autoFinger(n.p, hand);
      return {
        id: `sc-${idx}-${n.s}-${n.p}`,
        midi: n.p,
        startBeat,
        duration,
        measure,
        hand,
        finger,
        velocity: Math.min(0.95, Math.max(0.45, 0.5 + 0.44 * Math.min(1, n.a ?? 0.75))),
      };
    }).sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);

    const measures = [];
    for (let b = 1; b <= sc.bars; b++) {
      const mNotes = notes.filter(n => n.measure === b);
      const pm = presetMeta?.measures?.[b - 1];
      const chord = pm ? pm.chord : classifyChordFromNotes(mNotes, preferFlats);
      const lCount = mNotes.filter(n => n.hand === 'L').length;
      const rCount = mNotes.filter(n => n.hand === 'R').length;
      measures.push({
        number: b,
        chord,
        lCount,
        rCount,
        section: pm ? pm.section : (sc.bars <= 8 ? 'Section' : b <= 4 ? 'Part A' : b <= 8 ? 'Part B' : 'Part C'),
        tip: pm ? pm.tip : `左手 ${lCount} 音 · 右手 ${rCount} 音（點選此小節可鎖定單段反覆練習）`,
      });
    }

    const media = bridge.getMedia();
    return {
      title: sc.title,
      bpm: sc.bpm,
      beatsPerBar,
      barBeats,
      preferFlats,
      easyTranspose: presetMeta ? presetMeta.easyTranspose : 0,
      easyTransposeLabel: presetMeta ? presetMeta.easyTransposeLabel : null,
      originLabel: media
        ? (media.type === 'video' ? 'Basic Pitch 影片辨識' : 'Basic Pitch 音檔辨識')
        : presetMeta ? '內建示範曲（與五線譜同步）' : '同步目前五線譜',
      mediaUrl: media?.url || null,
      mediaStart: sc.t0, // 第 0 拍（第一個音）在原始影音的秒數
      mediaType: media?.type || null,
      measures,
      notes,
    };
  }

  /* ---------- Controller ---------- */
  const layout = computeLayout();
  const canvas = $('pWaterfallCanvas');
  const ctx2d = canvas.getContext('2d');
  const keyEls = new Map();
  let measureCards = [];
  let drawnSig = '';
  let drawnSong = null;

  const state = {
    view: 'score', // 'score' | 'practice'
    song: null,
    isPlaying: false,
    currentBeat: 0,
    speedPct: 100,
    handFilter: 'both',
    practiceMode: 'play',
    transpose: 0,
    metronomeOn: false,
    showLabels: true,
    countIn: false,
    autoRamp: false,
    loopRange: null, // { start, end } 1-indexed
    loopCount: 1,
    videoAudioOn: false,
    lastFrameTs: null,
    triggered: new Set(),
    lastMetroBeat: -1,
    userPressed: new Set(),
    userVoices: new Map(), // midi -> voice (for CC64 sustain in practice mode)
    sustainedUserVoices: new Map(),
    sustainDown: false,
    lineInActive: false,
    lineInMidis: new Set(),
    waitTargets: new Set(),
    waitSatisfied: new Set(),
    waitNoteObjs: [],
    isWaiting: false,
    countInRem: 0,
    countInTimer: null,
    lastMeasureIdx: -1,
    activeVoices: [],
    cWidth: 0,
    cHeight: 0,
    dpr: window.devicePixelRatio || 1,
  };

  function shiftMidi(midi) {
    let m = midi + state.transpose;
    while (m < KEYBOARD_START_MIDI) m += 12;
    while (m > KEYBOARD_END_MIDI) m -= 12;
    return m;
  }

  /* ---------- Build 61-Key Practice Keyboard ---------- */
  function buildKeyboard() {
    const kb = $('pKeyboard');
    kb.innerHTML = '';
    keyEls.clear();
    for (const [midi, geo] of layout.keys) {
      const el = document.createElement('div');
      el.className = `p-key ${geo.black ? 'black' : 'white'}`;
      el.dataset.midi = String(midi);
      el.style.left = `${geo.xNorm * 100}%`;
      el.style.width = `${geo.wNorm * 100}%`;

      const lbl = document.createElement('span');
      lbl.className = 'p-key-lbl';
      lbl.textContent = !geo.black
        ? (midi % 12 === 0 ? midiToName(midi, true) : midiToName(midi, true).replace(/\d+$/, ''))
        : '';
      el.appendChild(lbl);

      if (MIDI_TO_KBD[midi]) {
        const kbd = document.createElement('span');
        kbd.className = 'p-key-kbd';
        kbd.textContent = MIDI_TO_KBD[midi];
        el.appendChild(kbd);
      }

      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        handleUserNoteOn(midi, 0.84);
      });
      el.addEventListener('pointerup', () => handleUserNoteOff(midi));
      el.addEventListener('pointerleave', () => {
        if (state.userPressed.has(midi)) handleUserNoteOff(midi);
      });

      kb.appendChild(el);
      keyEls.set(midi, el);
    }
  }

  function resizeCanvas() {
    const wrap = $('pWaterfallWrap');
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    state.cWidth = Math.floor(rect.width);
    state.cHeight = Math.floor(rect.height);
    state.dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(state.cWidth * state.dpr);
    canvas.height = Math.floor(state.cHeight * state.dpr);
    drawnSig = '';
  }

  /* ---------- View Switching ---------- */
  function setView(view) {
    state.view = view;
    document.body.dataset.view = view;
    const isPractice = view === 'practice';
    $('scoreWorkspace').hidden = isPractice;
    $('practiceWorkspace').hidden = !isPractice;
    $('viewScoreBtn').classList.toggle('active', !isPractice);
    $('viewScoreBtn').setAttribute('aria-selected', String(!isPractice));
    $('viewPracticeBtn').classList.toggle('active', isPractice);
    $('viewPracticeBtn').setAttribute('aria-selected', String(isPractice));

    if (isPractice) {
      bridge.stopScorePlay();
      // If user hasn't created or uploaded a score yet, auto-load Merry Christmas Mr. Lawrence!
      if (!bridge.getScore()) {
        loadPreset('mcml');
      } else {
        syncFromBridgeScore(false);
      }
      requestAnimationFrame(() => resizeCanvas());
    } else {
      pausePractice();
      stopLineIn();
    }
  }

  function loadPreset(presetId) {
    const p = PRESETS[presetId];
    if (!p) return;
    activePresetId = presetId;
    bridge.loadStructuredPreset(p);
    $('pPresetSelect').value = presetId;
  }

  function syncFromBridgeScore(preserveBeat = false) {
    const sc = bridge.getScore();
    const adapted = scoreToPracticeSong(sc);
    if (!adapted) return;

    const sameTitle = state.song && state.song.title === adapted.title && state.song.measures.length === adapted.measures.length;
    if (!preserveBeat || !sameTitle) {
      pausePractice();
      state.currentBeat = 0;
      state.loopRange = null;
      state.loopCount = 1;
      state.transpose = 0;
      state.triggered.clear();
      state.lastMetroBeat = -1;
      clearWaitState();
    }
    state.song = adapted;

    // Update UI metadata
    $('pPieceTitle').textContent = adapted.title;
    $('pSourceOrigin').textContent = adapted.originLabel;
    $('pPresetSelect').value = (activePresetId && PRESETS[activePresetId]?.title === adapted.title) ? activePresetId : 'current';

    // Transpose button label
    updateTransposeBtn();

    // Reference video / audio panel
    const vp = $('pVideoPanel');
    const rv = $('pRefVideo');
    const ra = $('pRefAudio');
    if (adapted.mediaUrl) {
      vp.hidden = false;
      if (adapted.mediaType === 'video') {
        if (rv.src !== adapted.mediaUrl) rv.src = adapted.mediaUrl;
        rv.hidden = false;
        ra.src = '';
      } else {
        if (ra.src !== adapted.mediaUrl) ra.src = adapted.mediaUrl;
        rv.hidden = true;
        rv.src = '';
      }
      syncMediaMute();
    } else {
      vp.hidden = true;
      rv.src = '';
      ra.src = '';
    }

    renderMeasureStrip();
    updateSpeedUI();
    updateLoopUI();
    updateTelemetry(true);
  }

  /* ---------- Measure Strip & Loop Controls ---------- */
  function renderMeasureStrip() {
    const strip = $('pMeasureStrip');
    strip.innerHTML = '';
    measureCards = [];
    if (!state.song) return;

    const maxNotes = Math.max(1, ...state.song.measures.map(m => m.lCount + m.rCount));

    state.song.measures.forEach(m => {
      const chordStr = transposeChord(m.chord, state.transpose, state.song.preferFlats);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'p-mcard';
      btn.dataset.measure = String(m.number);
      btn.setAttribute('role', 'option');
      btn.title = `點選循環第 ${m.number} 小節（Shift+點選可拉出區間）`;
      btn.innerHTML = `
        <div class="p-mcard-top">
          <span class="p-mcard-num">M${m.number}</span>
          <span>${m.section}</span>
        </div>
        <div class="p-mcard-chord">${chordStr}</div>
        <div class="p-mcard-viz">
          <div class="p-viz-track"><div class="p-viz-lh" style="width:${Math.min(100, (m.lCount / maxNotes) * 140)}%"></div></div>
          <div class="p-viz-track"><div class="p-viz-rh" style="width:${Math.min(100, (m.rCount / maxNotes) * 140)}%"></div></div>
        </div>
        <div class="p-mcard-prog"><div class="p-mcard-prog-fill"></div></div>
      `;
      btn.addEventListener('click', e => handleMeasureClick(m.number, e.shiftKey));
      strip.appendChild(btn);
      measureCards.push(btn);
    });
  }

  function handleMeasureClick(num, isShift) {
    if (!state.song) return;
    const { barBeats } = state.song;
    if (isShift && state.loopRange) {
      const start = Math.min(state.loopRange.start, num);
      const end = Math.max(state.loopRange.end, num);
      state.loopRange = { start, end };
      state.loopCount = 1;
      seekToBeat(barBeats[start - 1]);
    } else if (state.loopRange && state.loopRange.start === num && state.loopRange.end === num) {
      state.loopRange = null;
      state.loopCount = 1;
    } else {
      state.loopRange = { start: num, end: num };
      state.loopCount = 1;
      seekToBeat(barBeats[num - 1]);
    }
    updateLoopUI();
    updateTelemetry(true);
  }

  function updateLoopUI() {
    const pill = $('pLoopPill');
    const clearBtn = $('pClearLoopBtn');
    const toggleBtn = $('pLoopToggleBtn');
    const counter = $('pLoopCounter');

    if (state.loopRange && state.song) {
      const { start, end } = state.loopRange;
      const c = transposeChord(state.song.measures[start - 1]?.chord || '', state.transpose, state.song.preferFlats);
      pill.textContent = start === end
        ? `單段循環中：第 ${start} 小節（${c}）`
        : `區間循環中：第 ${start} – ${end} 小節（共 ${end - start + 1} 小節）`;
      pill.classList.add('looping');
      clearBtn.hidden = false;
      toggleBtn.classList.add('active');
      counter.hidden = false;
      counter.textContent = `第 ${state.loopCount} 輪`;
    } else {
      pill.textContent = '全曲播放（點選任一小節即可循環，Shift + 點選可拉出區間）';
      pill.classList.remove('looping');
      clearBtn.hidden = true;
      toggleBtn.classList.remove('active');
      counter.hidden = true;
    }

    measureCards.forEach((card, idx) => {
      const n = idx + 1;
      const inLoop = state.loopRange && n >= state.loopRange.start && n <= state.loopRange.end;
      card.classList.toggle('in-loop', !!inLoop);
      card.setAttribute('aria-selected', inLoop ? 'true' : 'false');
    });
  }

  /* ---------- Playback Engine (uses piano-score's Salamander Grand Piano V3!) ---------- */
  function playPractice() {
    if (!state.song) return;
    bridge.resumeAudio();
    if (state.isPlaying) return;

    const { barBeats } = state.song;
    if (state.loopRange) {
      const sBeat = barBeats[state.loopRange.start - 1];
      const eBeat = barBeats[state.loopRange.end];
      if (state.currentBeat < sBeat || state.currentBeat >= eBeat - 0.05) {
        seekToBeat(sBeat);
      }
    } else if (state.currentBeat >= endBeat() - 0.05) {
      seekToBeat(0);
    }

    if (state.countIn && !state.isWaiting) {
      runCountIn(() => startActivePlay());
    } else {
      startActivePlay();
    }
  }

  function startActivePlay() {
    state.isPlaying = true;
    state.lastFrameTs = performance.now();
    $('pPlayBtn').textContent = '⏸ 暫停';
    syncMedia(true);
  }

  function pausePractice() {
    cancelCountIn();
    state.isPlaying = false;
    state.lastFrameTs = null;
    $('pPlayBtn').textContent = '▶ 播放';
    stopPracticeVoices();
    syncMedia(false);
  }

  function trackVoice(v) {
    if (!v) return;
    state.activeVoices.push(v);
    if (state.activeVoices.length > 48) state.activeVoices.shift();
  }

  // 目前播放範圍的終點拍；循環時不含下一小節的第一拍
  function endBeat() {
    return state.song.barBeats[state.loopRange ? state.loopRange.end : state.song.measures.length];
  }

  function stopPracticeVoices() {
    for (const v of state.activeVoices) {
      try { v?.release?.(); } catch {}
    }
    state.activeVoices = [];
  }

  function togglePlay() {
    if (state.isPlaying || state.countInTimer) pausePractice();
    else playPractice();
  }

  function seekToBeat(beat) {
    if (!state.song) return;
    const total = state.song.barBeats[state.song.measures.length];
    state.currentBeat = Math.max(0, Math.min(total - 0.01, beat));
    state.triggered.clear();
    state.lastMetroBeat = Math.floor(state.currentBeat) - 1;
    clearWaitState();
    syncMedia(state.isPlaying);
    updateTelemetry(true);
  }

  function runCountIn(done) {
    cancelCountIn();
    const beats = Math.round(state.song.beatsPerBar) || 4;
    state.countInRem = beats;
    const beatMs = (60 / (state.song.bpm * (state.speedPct / 100))) * 1000;
    $('pCountInOverlay').hidden = false;

    const tick = () => {
      if (state.countInRem <= 0) {
        $('pCountInOverlay').hidden = true;
        state.countInTimer = null;
        done();
        return;
      }
      $('pCountInNum').textContent = String(state.countInRem);
      bridge.playClick(state.countInRem === beats);
      state.countInRem--;
      state.countInTimer = setTimeout(tick, beatMs);
    };
    tick();
  }

  function cancelCountIn() {
    if (state.countInTimer) {
      clearTimeout(state.countInTimer);
      state.countInTimer = null;
    }
    state.countInRem = 0;
    $('pCountInOverlay').hidden = true;
  }

  function syncMedia(shouldPlay) {
    if (!state.song?.mediaUrl) return;
    const media = state.song.mediaType === 'video' ? $('pRefVideo') : $('pRefAudio');
    if (!media || !media.src) return;
    const sec = state.song.mediaStart + (state.currentBeat / state.song.bpm) * 60;
    try {
      media.playbackRate = Math.max(0.25, Math.min(2, state.speedPct / 100));
      if (Math.abs(media.currentTime - sec) > 0.25) media.currentTime = Math.max(0, sec);
      if (shouldPlay && !state.isWaiting) media.play().catch(() => {});
      else media.pause();
    } catch {}
  }

  function syncMediaMute() {
    $('pRefVideo').muted = !state.videoAudioOn;
    $('pRefAudio').muted = !state.videoAudioOn;
    $('pToggleVideoAudio').textContent = state.videoAudioOn ? '原音：開' : '原音：關';
  }

  /* ---------- Wait-for-Key Mode ---------- */
  function findNextWaitGroup(prevBeat, nextBeat) {
    const end = endBeat();
    const cands = state.song.notes.filter(n => {
      if (n.startBeat >= end) return false;
      if (state.triggered.has(n.id)) return false;
      if (state.handFilter !== 'both' && n.hand !== state.handFilter) return false;
      return n.startBeat >= prevBeat - 0.02 && n.startBeat <= nextBeat + 0.015;
    });
    if (!cands.length) return null;
    const minB = Math.min(...cands.map(c => c.startBeat));
    const group = state.song.notes.filter(n => {
      if (state.triggered.has(n.id)) return false;
      if (state.handFilter !== 'both' && n.hand !== state.handFilter) return false;
      return Math.abs(n.startBeat - minB) < 0.05;
    });
    return {
      onsetBeat: minB,
      notes: group,
      midis: group.map(n => shiftMidi(n.midi)),
    };
  }

  function enterWaitState(midis, notes) {
    state.isWaiting = true;
    state.waitTargets = new Set(midis);
    state.waitSatisfied = new Set();
    state.waitNoteObjs = notes;
    syncMedia(false);
    const names = [...state.waitTargets]
      .sort((a, b) => a - b)
      .map(m => midiToName(m, state.song.preferFlats))
      .join(' + ');
    $('pWaitText').textContent = `等待按鍵：請彈出 ${names}（點擊琴鍵、按電腦鍵盤或 MIDI 琴）`;
    $('pWaitBanner').hidden = false;
  }

  function clearWaitState() {
    state.isWaiting = false;
    state.waitTargets.clear();
    state.waitSatisfied.clear();
    state.waitNoteObjs = [];
    $('pWaitBanner').hidden = true;
  }

  function handleUserNoteOn(midi, vel = 0.85, source = 'ui') {
    bridge.resumeAudio();
    if (source !== 'linein') state.userPressed.add(midi); // Line-In 沒有放開事件，亮鍵由 lineInMidis 負責

    // Release any previous voice on same pitch before re-striking
    for (const voices of [state.userVoices, state.sustainedUserVoices]) {
      try { voices.get(midi)?.release?.(0.1); } catch {}
      voices.delete(midi);
    }

    // If external hardware (MIDI / Line-In) and user enabled "電鋼琴發聲（網頁靜音）", skip browser playback!
    const isExternal = source === 'midi' || source === 'linein';
    const shouldSound = !(isExternal && bridge.isLocalMuted()) && source !== 'linein';
    if (shouldSound) {
      const v = bridge.playNote(midi, vel, undefined, source === 'midi' ? undefined : 0.9);
      if (v) state.userVoices.set(midi, v);
      trackVoice(v);
    }

    if (state.isWaiting && state.waitTargets.has(midi)) {
      state.waitSatisfied.add(midi);
      if ([...state.waitTargets].every(m => state.waitSatisfied.has(m))) {
        for (const n of state.waitNoteObjs) state.triggered.add(n.id);
        clearWaitState();
        state.lastFrameTs = performance.now();
        syncMedia(state.isPlaying);
      }
    }
  }

  function handleUserNoteOff(midi) {
    state.userPressed.delete(midi);
    const v = state.userVoices.get(midi);
    if (v) {
      state.userVoices.delete(midi);
      if (state.sustainDown) {
        state.sustainedUserVoices.set(midi, v);
      } else {
        try { v.release?.(0.2); } catch {}
      }
    }
  }

  function handlePracticeSustain(down) {
    state.sustainDown = !!down;
    if (!state.sustainDown) {
      for (const [m, v] of state.sustainedUserVoices) {
        state.sustainedUserVoices.delete(m);
        try { v.release?.(0.22); } catch {}
      }
    }
  }

  function releaseAllUser() {
    for (const m of [...state.userPressed]) handleUserNoteOff(m);
  }

  /* ---------- 60fps Render & Audio Trigger Loop ---------- */
  function roundRect(c, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.lineTo(x + w - rad, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rad);
    c.lineTo(x + w, y + h - rad);
    c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    c.lineTo(x + rad, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rad);
    c.lineTo(x, y + rad);
    c.quadraticCurveTo(x, y, x + rad, y);
    c.closePath();
  }

  function drawWaterfall() {
    if (!state.song || state.cWidth < 10 || state.cHeight < 10) return;
    const c = ctx2d;
    const w = state.cWidth;
    const h = state.cHeight;
    // 畫面沒變就不重畫（暫停或等待按鍵時省電）
    const sig = [
      state.currentBeat, w, h, state.dpr, state.loopRange?.start, state.loopRange?.end,
      state.transpose, state.handFilter, state.isWaiting, ...state.waitTargets,
    ].join();
    if (sig === drawnSig && state.song === drawnSong) return;
    drawnSig = sig;
    drawnSong = state.song;
    const { barBeats } = state.song;
    const beatsVisible = 7.5;
    const pxPerBeat = h / beatsVisible;
    const hitY = h - 4;

    c.save();
    c.scale(state.dpr, state.dpr);
    c.clearRect(0, 0, w, h);

    // Key column lanes
    for (const [, k] of layout.keys) {
      const kx = k.xNorm * w;
      const kw = k.wNorm * w;
      if (k.black) {
        c.fillStyle = 'rgba(0, 0, 0, 0.28)';
        c.fillRect(kx, 0, kw, h);
      } else if (k.midi % 12 === 0) {
        c.strokeStyle = 'rgba(214, 178, 114, 0.12)';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(Math.round(kx) + 0.5, 0);
        c.lineTo(Math.round(kx) + 0.5, h);
        c.stroke();
      }
    }

    // Measure gridlines & chord watermarks
    const totalM = state.song.measures.length;
    for (let mi = 0; mi <= totalM; mi++) {
      const beatPos = barBeats[mi];
      const y = hitY - (beatPos - state.currentBeat) * pxPerBeat;
      if (y < -40 || y > h + 40) continue;

      const isLoopEdge = state.loopRange && (mi + 1 === state.loopRange.start || mi === state.loopRange.end);
      c.strokeStyle = isLoopEdge ? 'rgba(236, 205, 146, 0.72)' : 'rgba(244, 239, 230, 0.13)';
      c.lineWidth = isLoopEdge ? 1.8 : 1;
      c.beginPath();
      c.moveTo(0, Math.round(y) + 0.5);
      c.lineTo(w, Math.round(y) + 0.5);
      c.stroke();

      if (mi < totalM) {
        const mObj = state.song.measures[mi];
        const chordLbl = transposeChord(mObj.chord, state.transpose, state.song.preferFlats);
        const inLoop = state.loopRange && mObj.number >= state.loopRange.start && mObj.number <= state.loopRange.end;

        if (inLoop) {
          const bandTop = hitY - (barBeats[mi + 1] - state.currentBeat) * pxPerBeat;
          c.fillStyle = 'rgba(214, 178, 114, 0.05)';
          c.fillRect(0, bandTop, w, y - bandTop);
        }

        c.font = '600 11px ui-monospace, monospace';
        c.fillStyle = inLoop ? 'rgba(236, 205, 146, 0.9)' : 'rgba(195, 185, 170, 0.45)';
        c.fillText(`M${mObj.number}`, 10, y - 6);

        c.font = '600 13px "Noto Serif TC", Georgia, serif';
        c.fillStyle = inLoop ? 'rgba(236, 205, 146, 0.95)' : 'rgba(244, 239, 230, 0.38)';
        c.fillText(chordLbl, 38, y - 6);
      }
    }

    // Falling notes
    const minB = state.currentBeat - 1.5;
    const maxB = state.currentBeat + beatsVisible + 1.0;

    for (const note of state.song.notes) {
      const noteEnd = note.startBeat + note.duration;
      if (note.startBeat > maxB) break; // notes 依 startBeat 排序
      if (noteEnd < minB) continue;

      const sm = shiftMidi(note.midi);
      const geo = layout.keys.get(sm);
      if (!geo) continue;

      const isoOut = state.handFilter !== 'both' && note.hand !== state.handFilter;
      const loopOut = state.loopRange && (note.measure < state.loopRange.start || note.measure > state.loopRange.end);

      const x = geo.xNorm * w + 1.5;
      const nw = Math.max(6, geo.wNorm * w - 3);
      const botY = hitY - (note.startBeat - state.currentBeat) * pxPerBeat;
      const topY = hitY - (noteEnd - state.currentBeat) * pxPerBeat;
      const nh = Math.max(10, botY - topY - 2);
      const hitting = state.currentBeat >= note.startBeat - 0.03 && state.currentBeat <= noteEnd - 0.02;
      const waiting = state.isWaiting && state.waitTargets.has(sm) && Math.abs(note.startBeat - state.currentBeat) < 0.15;

      c.save();
      c.globalAlpha = isoOut ? 0.16 : loopOut ? 0.24 : 1.0;

      const isLH = note.hand === 'L';
      const grad = c.createLinearGradient(x, topY, x, botY);
      if (isLH) {
        grad.addColorStop(0, hitting ? '#9dd0f7' : '#6aaae3');
        grad.addColorStop(1, hitting ? '#5b9bd5' : '#2d6396');
      } else {
        grad.addColorStop(0, hitting ? '#ffd59c' : '#eeaa5e');
        grad.addColorStop(1, hitting ? '#e59a4b' : '#b2621d');
      }

      if (hitting || waiting) {
        c.shadowColor = waiting ? 'rgba(236, 205, 146, 0.92)' : isLH ? 'rgba(91, 155, 213, 0.72)' : 'rgba(229, 154, 75, 0.75)';
        c.shadowBlur = waiting ? 18 : 12;
      }

      roundRect(c, x, topY, nw, nh, 4.5);
      c.fillStyle = grad;
      c.fill();

      c.shadowBlur = 0;
      c.strokeStyle = waiting ? '#fff2cf' : hitting ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.22)';
      c.lineWidth = waiting ? 1.8 : 1;
      c.stroke();

      if (nh >= 15 && !isoOut) {
        c.fillStyle = isLH ? '#f5fbff' : '#1b1107';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        const cx = x + nw / 2;
        if (nh >= 32 && nw >= 16) {
          c.font = '700 9.5px ui-monospace, monospace';
          c.fillText(midiToName(sm, state.song.preferFlats), cx, topY + nh - 9);
          if (note.finger) {
            c.font = '600 9px sans-serif';
            c.fillText(String(note.finger), cx, topY + 9);
          }
        } else if (note.finger && nw >= 12) {
          c.font = '700 9.5px ui-monospace, monospace';
          c.fillText(String(note.finger), cx, topY + nh / 2 + 0.5);
        }
      }
      c.restore();
    }

    // Brass strike line
    const sg = c.createLinearGradient(0, hitY - 12, 0, hitY + 4);
    sg.addColorStop(0, 'rgba(214, 178, 114, 0)');
    sg.addColorStop(1, 'rgba(214, 178, 114, 0.26)');
    c.fillStyle = sg;
    c.fillRect(0, hitY - 12, w, 16);
    c.strokeStyle = 'rgba(214, 178, 114, 0.55)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, hitY);
    c.lineTo(w, hitY);
    c.stroke();

    c.restore();
  }

  function updateKeyboardAndTelemetry(forceScroll = false) {
    if (!state.song) return;
    const activeL = new Set();
    const activeR = new Set();
    for (const note of state.song.notes) {
      if (state.handFilter !== 'both' && note.hand !== state.handFilter) continue;
      if (state.currentBeat >= note.startBeat - 0.02 && state.currentBeat < note.startBeat + note.duration - 0.02) {
        const m = shiftMidi(note.midi);
        if (note.hand === 'L') activeL.add(m);
        else activeR.add(m);
      }
    }

    for (const [midi, el] of keyEls) {
      el.classList.toggle('active-L', activeL.has(midi));
      el.classList.toggle('active-R', activeR.has(midi));
      el.classList.toggle('active-user', state.userPressed.has(midi) || state.lineInMidis.has(midi));
      el.classList.toggle('wait-target', state.isWaiting && state.waitTargets.has(midi) && !state.waitSatisfied.has(midi));
    }

    const fmt = s => s.size ? [...s].sort((a, b) => a - b).map(m => midiToName(m, state.song.preferFlats)).join(' · ') : '—';
    setText($('pLhKeys'), fmt(activeL));
    setText($('pRhKeys'), fmt(activeR));

    updateTelemetry(forceScroll);
  }

  function updateTelemetry(forceScroll = false) {
    if (!state.song) return;
    const { barBeats } = state.song;
    const totalM = state.song.measures.length;
    const mi = barIndex(barBeats, state.currentBeat);
    const mObj = state.song.measures[mi];
    const beatInBar = Math.floor(state.currentBeat - barBeats[mi]);
    const progPct = ((state.currentBeat - barBeats[mi]) / (barBeats[mi + 1] - barBeats[mi])) * 100;

    if (state.lastMeasureIdx !== mi || forceScroll) {
      state.lastMeasureIdx = mi;
      $('pChordName').textContent = transposeChord(mObj.chord, state.transpose, state.song.preferFlats);
      $('pSectionTag').textContent = mObj.section;
      $('pMeasureReadout').textContent = `M${mObj.number} / ${totalM}`;
      $('pPieceTip').textContent = mObj.tip;

      measureCards.forEach((card, idx) => {
        card.classList.toggle('is-current', idx === mi);
        const f = card.querySelector('.p-mcard-prog-fill');
        if (f && idx !== mi) f.style.width = '0%';
      });

      const cur = measureCards[mi];
      if (cur && (state.isPlaying || forceScroll)) {
        cur.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      }
    }

    const curCard = measureCards[mi];
    if (curCard) {
      const f = curCard.querySelector('.p-mcard-prog-fill');
      if (f) f.style.width = `${progPct.toFixed(1)}%`;
    }

    const dots = $('pBeatDots').children;
    for (let i = 0; i < dots.length; i++) {
      dots[i].classList.toggle('active', i === beatInBar % dots.length);
    }
  }

  function setSpeed(pct) {
    state.speedPct = Math.max(25, Math.min(125, pct));
    $('pSpeedSlider').value = String(state.speedPct);
    updateSpeedUI();
    syncMedia(state.isPlaying);
  }

  function updateSpeedUI() {
    const bpm = state.song ? state.song.bpm : 96;
    const eff = Math.round(bpm * (state.speedPct / 100));
    $('pSpeedVal').textContent = `${state.speedPct}% · ${eff} BPM`;
    document.querySelectorAll('.p-preset-speed').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.speed) === state.speedPct);
    });
  }

  function updateTransposeBtn() {
    const btn = $('pTransposeBtn');
    if (!state.song) return;
    if (state.song.easyTranspose) {
      btn.classList.toggle('active', state.transpose !== 0);
      btn.textContent = state.transpose !== 0
        ? (state.song.easyTransposeLabel || `移調 (${state.transpose})`)
        : '原調 ↔ 簡易調';
    } else {
      btn.classList.toggle('active', state.transpose !== 0);
      btn.textContent = state.transpose === 0 ? '移調 ±0' : `移調 ${state.transpose > 0 ? '+' : ''}${state.transpose}`;
    }
  }

  function tickLoop(ts) {
    if (state.view === 'practice' && state.song) {
      if (state.isPlaying) {
        const dt = state.lastFrameTs ? Math.min(0.1, (ts - state.lastFrameTs) / 1000) : 0;
        state.lastFrameTs = ts;

        if (!state.isWaiting) {
          const effBpm = state.song.bpm * (state.speedPct / 100);
          const dBeats = (dt * effBpm) / 60;
          const prevBeat = state.currentBeat;
          let nextBeat = prevBeat + dBeats;

          if (state.practiceMode === 'wait') {
            const grp = findNextWaitGroup(prevBeat, nextBeat);
            if (grp) {
              state.currentBeat = grp.onsetBeat;
              enterWaitState(grp.midis, grp.notes);
              nextBeat = state.currentBeat;
            }
          }

          if (!state.isWaiting) {
            state.currentBeat = nextBeat;
            const secPerBeat = 60 / effBpm;
            const end = endBeat();
            for (const note of state.song.notes) {
              if (note.startBeat >= end) break;
              if (state.triggered.has(note.id)) continue;
              if (note.startBeat >= prevBeat - 0.04 && note.startBeat <= state.currentBeat + 0.015) {
                state.triggered.add(note.id);
                if (state.handFilter !== 'both' && note.hand !== state.handFilter) continue;
                const velScale = state.videoAudioOn && state.song.mediaUrl ? 0.45 : 1.0;
                trackVoice(bridge.playNote(shiftMidi(note.midi), note.velocity * velScale, undefined, Math.max(0.16, note.duration * secPerBeat)));
              }
            }

            // Metronome
            if (state.metronomeOn && state.currentBeat < end) {
              const bf = Math.floor(state.currentBeat);
              if (bf > state.lastMetroBeat) {
                state.lastMetroBeat = bf;
                bridge.playClick(state.song.barBeats.includes(bf));
              }
            }

            // Loop or end
            if (state.loopRange) {
              const sB = state.song.barBeats[state.loopRange.start - 1];
              if (state.currentBeat >= end) {
                state.loopCount++;
                if (state.autoRamp && state.speedPct < 100) setSpeed(Math.min(100, state.speedPct + 5));
                state.currentBeat = sB;
                state.triggered.clear();
                state.lastMetroBeat = Math.floor(sB) - 1;
                updateLoopUI();
                syncMedia(true);
              }
            } else if (state.currentBeat >= end) {
              state.currentBeat = 0;
              state.triggered.clear();
              state.lastMetroBeat = -1;
              pausePractice();
            }
          }
        }
      }

      if (state.lineInActive) processLineInFrame();
      updateKeyboardAndTelemetry(false);
      drawWaterfall();
    }

    requestAnimationFrame(tickLoop);
  }

  /* ---------- Line-In Real-Time Pitch / Chord Detection (Goertzel + FFT) ---------- */
  let lineInStream = null;
  let lineInNode = null;
  let lineInAnalyser = null;
  let lineInTimeBuf = null;
  let lineInFreqBuf = null;
  let lineInReq = 0; // 等待授權期間若已關閉，用來丟棄過期的串流
  const lineInHitStreaks = new Map();
  // 已過關、可能還在響的音：要重新觸鍵才能再過關。midi -> { since, low, riseAt }
  const lineInRinging = new Map();
  // 門檻用 Salamander 取樣量的：餘音最多回升 1.09 倍，重彈（含踩踏板輕彈）至少 1.2 倍。
  // ponytail: 半音等緊鄰的低音仍可能互相誤認（4096 點頻率解析度的極限），要更準得換更長的窗或改用 MIDI
  const REATTACK_RISE = 1.2;
  const REATTACK_HOLD_MS = 70;
  let hann = new Float32Array(0);

  function midiToFreq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  function goertzelMag(samples, freq, sr) {
    const N = samples.length;
    const k = (N * freq) / sr;
    const omega = (2 * Math.PI * k) / N;
    const coeff = 2 * Math.cos(omega);
    if (hann.length !== N) hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < N; i++) {
      s0 = samples[i] * hann[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const p = Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2);
    return Math.sqrt(p) / N;
  }

  function probeTargetNoteSNR(samples, midi, sr) {
    const N = samples.length;
    const f0 = midiToFreq(midi);
    const minGuardHz = (2.25 * sr) / N; // cleanly outside Hann window main lobe
    const g0 = Math.max(f0 * 0.045, minGuardHz);
    const e0 = goertzelMag(samples, f0, sr);
    const fl0 = f0 - g0 > 20 ? goertzelMag(samples, f0 - g0, sr) : e0;
    const fh0 = goertzelMag(samples, f0 + g0, sr);
    const floor0 = Math.min(fl0, fh0) * 0.6 + (fl0 + fh0) * 0.2 + 1e-6;
    const snr0 = e0 / floor0;

    let e2 = 0, snr2 = 0;
    if (f0 * 2 < sr * 0.42) {
      const f2 = f0 * 2;
      const g2 = Math.max(f2 * 0.045, minGuardHz);
      e2 = goertzelMag(samples, f2, sr);
      const fl2 = goertzelMag(samples, f2 - g2, sr);
      const fh2 = goertzelMag(samples, f2 + g2, sr);
      const floor2 = Math.min(fl2, fh2) * 0.6 + (fl2 + fh2) * 0.2 + 1e-6;
      snr2 = e2 / floor2;
    }
    return {
      signal: e0 + 0.45 * e2,
      snr: Math.max(snr0, snr2 * 0.85),
    };
  }

  // 追蹤餘音的最低強度；明顯回升並持續一小段時間＝重新觸鍵
  function isReattack(r, signal, hit, now) {
    if (now - r.since < 150) { r.low = signal; return false; } // 起音還在爬升
    if (!hit || signal <= r.low * REATTACK_RISE) {
      r.low = Math.min(r.low, signal);
      r.riseAt = 0;
      return false;
    }
    r.riseAt ||= now;
    return now - r.riseAt >= REATTACK_HOLD_MS;
  }

  function processLineInFrame() {
    if (!state.lineInActive || !lineInAnalyser) return;
    lineInAnalyser.getFloatTimeDomainData(lineInTimeBuf);
    const sr = lineInAnalyser.context.sampleRate;

    // 1. Update VU Meter
    const { rms } = bridge.paintVu($('pVuFill'), lineInTimeBuf);

    const sens = Number($('pLineInSens')?.value || 6); // 1..10 (higher = more sensitive)
    const rmsGate = 0.004 + (11 - sens) * 0.0022;
    const snrGate = 2.0 + (11 - sens) * 0.22;

    if (rms < rmsGate) {
      state.lineInMidis.clear();
      lineInHitStreaks.clear();
      lineInRinging.clear();
      $('pLineInDetected').textContent = '偵測音高：—';
      return;
    }

    // Use full 4096 samples (~85-93ms) so bass notes down to C2 (65 Hz) resolve cleanly
    const slice = lineInTimeBuf;

    const probe = midi => {
      const { signal, snr } = probeTargetNoteSNR(slice, midi, sr);
      return { signal, hit: signal > rmsGate * 0.22 && snr > snrGate };
    };
    // 每幀都追蹤（不只等待時），稍微搶拍的重彈才算數
    const now = performance.now();
    for (const [midi, r] of lineInRinging) {
      const { signal, hit } = probe(midi);
      if (isReattack(r, signal, hit, now)) lineInRinging.delete(midi);
    }

    // 2. Wait Mode: Targeted Multi-Note Verification (accurate for 2-hand chords!)
    if (state.isWaiting && state.waitTargets.size > 0) {
      const detected = [];
      for (const targetMidi of state.waitTargets) {
        if (state.waitSatisfied.has(targetMidi)) continue;
        if (lineInRinging.has(targetMidi)) continue;
        if (probe(targetMidi).hit) {
          const streak = (lineInHitStreaks.get(targetMidi) || 0) + 1;
          lineInHitStreaks.set(targetMidi, streak);
          detected.push(targetMidi);
          if (streak >= 2) {
            lineInRinging.set(targetMidi, { since: now, low: Infinity, riseAt: 0 });
            lineInHitStreaks.delete(targetMidi);
            handleUserNoteOn(targetMidi, Math.min(0.95, 0.5 + rms * 2), 'linein');
          }
        } else {
          lineInHitStreaks.set(targetMidi, 0);
        }
      }
      state.lineInMidis = new Set(detected);
      $('pLineInDetected').textContent = detected.length
        ? `偵測目標音：${detected.map(m => midiToName(m, state.song?.preferFlats)).join(' + ')}`
        : '等待目標音…';
      return;
    }

    // 3. Free-Play Mode: FFT spectral peak scan across C2..C6
    lineInAnalyser.getFloatFrequencyData(lineInFreqBuf);
    const binHz = sr / lineInAnalyser.fftSize;
    const peaks = [];
    for (let m = 36; m <= 84; m++) {
      const bin = Math.round(midiToFreq(m) / binHz);
      if (bin < 2 || bin >= lineInFreqBuf.length - 2) continue;
      const db = Math.max(lineInFreqBuf[bin], lineInFreqBuf[bin - 1], lineInFreqBuf[bin + 1]);
      const localFloor = (lineInFreqBuf[Math.max(1, bin - 4)] + lineInFreqBuf[Math.min(lineInFreqBuf.length - 1, bin + 4)]) * 0.5;
      const minDb = -66 + (11 - sens) * 2.5;
      if (db > minDb && db - localFloor > 7.5) {
        peaks.push({ midi: m, db });
      }
    }
    peaks.sort((a, b) => b.db - a.db);
    const picked = [];
    for (const p of peaks) {
      if (picked.length >= 3) break;
      const isOvertone = picked.some(k =>
        (p.midi === k.midi + 12 && p.db < k.db - 3) ||
        (p.midi === k.midi + 19 && p.db < k.db - 6)
      );
      if (!isOvertone) picked.push(p);
    }
    state.lineInMidis = new Set(picked.map(p => p.midi));
    $('pLineInDetected').textContent = picked.length
      ? `偵測音高：${picked.map(p => midiToName(p.midi, state.song?.preferFlats)).join(' · ')}`
      : '偵測音高：—';
  }

  function stopLineIn() {
    lineInReq++;
    state.lineInActive = false;
    state.lineInMidis.clear();
    lineInHitStreaks.clear();
    lineInRinging.clear();
    if (lineInNode) {
      try { lineInNode.disconnect(); } catch {}
      lineInNode = null;
    }
    lineInAnalyser = null;
    if (lineInStream) {
      lineInStream.getTracks().forEach(t => t.stop());
      lineInStream = null;
    }
    $('pLineInDot')?.classList.remove('linein-on');
    if ($('pLineInLabel')) $('pLineInLabel').textContent = 'Line-In 偵測';
    if ($('pLineInBar')) $('pLineInBar').hidden = true;
    if ($('pVuFill')) $('pVuFill').style.width = '0%';
  }

  async function toggleLineIn() {
    if (state.lineInActive) {
      stopLineIn();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      $('pLineInLabel').textContent = '不支援 Line-In';
      return;
    }
    const req = ++lineInReq;
    try {
      const ctx = bridge.getAudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      const stream = await navigator.mediaDevices.getUserMedia(bridge.buildAudioConstraints());
      if (req !== lineInReq) { stream.getTracks().forEach(t => t.stop()); return; }
      lineInStream = stream;
      bridge.refreshAudioInputs();

      lineInNode = ctx.createMediaStreamSource(lineInStream);
      lineInAnalyser = ctx.createAnalyser();
      lineInAnalyser.fftSize = 4096;
      lineInAnalyser.smoothingTimeConstant = 0.2;
      lineInNode.connect(lineInAnalyser); // Never connect to destination -> zero feedback!

      lineInTimeBuf = new Float32Array(lineInAnalyser.fftSize);
      lineInFreqBuf = new Float32Array(lineInAnalyser.frequencyBinCount);
      state.lineInActive = true;

      $('pLineInDot')?.classList.add('linein-on');
      $('pLineInLabel').textContent = 'Line-In 偵測中';
      $('pLineInBar').hidden = false;
    } catch {
      if (req !== lineInReq) return;
      stopLineIn();
      $('pLineInLabel').textContent = '無法開啟輸入';
    }
  }

  // Subscribe to Global Web MIDI events from app.js
  bridge.onMidiEvent(ev => {
    if (ev.type === 'noteon') handleUserNoteOn(ev.midi, ev.vel, 'midi');
    else if (ev.type === 'noteoff') handleUserNoteOff(ev.midi);
    else if (ev.type === 'sustain') handlePracticeSustain(ev.down);
    else if (ev.type === 'reset') { releaseAllUser(); handlePracticeSustain(false); }
  });

  /* ---------- Event Wiring ---------- */
  $('viewScoreBtn').addEventListener('click', () => setView('score'));
  $('viewPracticeBtn').addEventListener('click', () => setView('practice'));
  $('goPracticeBtn')?.addEventListener('click', () => setView('practice'));
  $('mcmlDemoBtn')?.addEventListener('click', () => loadPreset('mcml'));

  $('pPresetSelect').addEventListener('change', e => {
    const val = e.target.value;
    if (val === 'mcml' || val === 'canon') {
      loadPreset(val);
    } else if (bridge.getScore()) {
      activePresetId = null;
      syncFromBridgeScore(false);
    }
  });

  $('pFileIn').addEventListener('change', e => {
    const f = e.target.files?.[0];
    if (f) {
      activePresetId = null;
      bridge.handleFile(f);
    }
    e.target.value = '';
  });

  $('pLineInBtn')?.addEventListener('click', toggleLineIn);
  $('pAudioInSelect')?.addEventListener('change', e => {
    bridge.setSelectedAudioDevice(e.target.value);
    if (state.lineInActive) {
      stopLineIn();
      toggleLineIn();
    }
  });
  $('pToggleVideoAudio').addEventListener('click', () => {
    state.videoAudioOn = !state.videoAudioOn;
    syncMediaMute();
  });

  $('pPlayBtn').addEventListener('click', togglePlay);
  $('pRestartBtn').addEventListener('click', () => {
    if (!state.song) return;
    seekToBeat(state.loopRange ? state.song.barBeats[state.loopRange.start - 1] : 0);
  });
  $('pPrevBarBtn').addEventListener('click', () => {
    if (!state.song) return;
    const { barBeats } = state.song;
    seekToBeat(barBeats[Math.max(0, barIndex(barBeats, state.currentBeat) - 1)]);
  });
  $('pNextBarBtn').addEventListener('click', () => {
    if (!state.song) return;
    const { barBeats, measures } = state.song;
    seekToBeat(barBeats[Math.min(measures.length - 1, barIndex(barBeats, state.currentBeat) + 1)]);
  });
  $('pLoopToggleBtn').addEventListener('click', () => {
    if (!state.song) return;
    if (state.loopRange) {
      state.loopRange = null;
    } else {
      const m = barIndex(state.song.barBeats, state.currentBeat) + 1;
      state.loopRange = { start: m, end: m };
    }
    state.loopCount = 1;
    updateLoopUI();
  });
  $('pClearLoopBtn').addEventListener('click', () => {
    state.loopRange = null;
    state.loopCount = 1;
    updateLoopUI();
  });

  $('pChkCountIn').addEventListener('change', e => { state.countIn = e.target.checked; });
  $('pChkRamp').addEventListener('change', e => { state.autoRamp = e.target.checked; });

  $('pSpeedSlider').addEventListener('input', e => setSpeed(Number(e.target.value)));
  document.querySelectorAll('.p-preset-speed').forEach(btn => {
    btn.addEventListener('click', () => setSpeed(Number(btn.dataset.speed)));
  });

  document.querySelectorAll('.p-hand-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.handFilter = btn.dataset.hand;
      document.querySelectorAll('.p-hand-btn').forEach(b => b.classList.toggle('active', b === btn));
      clearWaitState();
      syncMedia(state.isPlaying);
    });
  });

  document.querySelectorAll('.p-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.practiceMode = btn.dataset.mode;
      document.querySelectorAll('.p-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
      clearWaitState();
      syncMedia(state.isPlaying);
    });
  });

  $('pTransposeBtn').addEventListener('click', () => {
    if (!state.song) return;
    if (state.song.easyTranspose) {
      state.transpose = state.transpose === 0 ? state.song.easyTranspose : 0;
    } else {
      state.transpose = state.transpose >= 5 ? -5 : state.transpose + 1;
    }
    clearWaitState(); // 目標音要用新的調重算
    syncMedia(state.isPlaying);
    updateTransposeBtn();
    renderMeasureStrip();
    updateLoopUI();
    updateTelemetry(true);
  });

  $('pMetronomeBtn').addEventListener('click', () => {
    state.metronomeOn = !state.metronomeOn;
    $('pMetronomeBtn').classList.toggle('active', state.metronomeOn);
  });

  $('pLabelsBtn').addEventListener('click', () => {
    state.showLabels = !state.showLabels;
    $('pLabelsBtn').classList.toggle('active', state.showLabels);
    $('pKeyboard').classList.toggle('hide-labels', !state.showLabels);
  });

  // Keyboard shortcuts when in Practice Mode
  window.addEventListener('keydown', e => {
    if (state.view !== 'practice' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.('input,select,textarea')) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
    if (e.code === 'ArrowLeft') { e.preventDefault(); $('pPrevBarBtn').click(); return; }
    if (e.code === 'ArrowRight') { e.preventDefault(); $('pNextBarBtn').click(); return; }
    if (e.code === 'KeyL') { $('pLoopToggleBtn').click(); return; }
    const midi = KBD_TO_MIDI[e.code];
    if (midi !== undefined) {
      e.preventDefault();
      handleUserNoteOn(midi, 0.82);
    }
  });
  window.addEventListener('keyup', e => {
    const midi = KBD_TO_MIDI[e.code];
    if (midi !== undefined) handleUserNoteOff(midi);
  });
  window.addEventListener('blur', releaseAllUser);

  window.addEventListener('resize', () => {
    if (state.view === 'practice') resizeCanvas();
  });

  // Stay synced with score edits / Basic Pitch transcriptions
  bridge.onScoreChange(sc => {
    if (sc && state.view === 'practice') syncFromBridgeScore(true); // 寫譜時不用同步，切過來時 setView 會做
  });
  let bannerTimer = 0;
  let warnUntil = 0;
  bridge.onStatusChange(st => {
    const banner = $('pAnalysisBanner');
    if (st.text) $('pAnalysisText').textContent = st.text;
    if (st.prog !== undefined) $('pAnalysisBar').style.width = `${st.prog}%`;
    if (st.text) warnUntil = st.warn ? Date.now() + 6000 : 0; // 錯誤訊息多留幾秒，不然練琴模式看不到
    if (st.working || st.warn) banner.hidden = false;
    clearTimeout(bannerTimer);
    if (!st.working) bannerTimer = setTimeout(() => { banner.hidden = true; }, Math.max(700, warnUntil - Date.now()));
  });

  // Initialize
  buildKeyboard();
  document.body.dataset.view = 'score';
  requestAnimationFrame(tickLoop);

  window.__practice = {
    state,
    setView,
    loadPreset,
    probeTargetNoteSNR,
    handleUserNoteOn,
    handleUserNoteOff,
    handlePracticeSustain,
  };
})();
