'use strict';
// Rumble Hints - a two-player co-op word hint game for one TV and two controllers.
// One player (the hinter) knows which words are gold; the controller tells them by rumble, or they peek
// while the guesser looks away. They say a one-word hint out loud; the guesser picks words.
(function () {
  const W = 1920, H = 1080, COLS = 5, ROWS = 5, N = COLS * ROWS;
  const BLANK = 0, GOLD = 1, ZAP = 2;
  const VERSION = 1;
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d');

  // ---------- tuning ----------
  const DEF = {
    goldCount: 8, zapCount: 3, batteries: 7, maxNumber: 4, bonusPick: true,
    rumbleHints: true, rumbleStrength: 0.9,
    pointsGold: 10, pointsWin: 50, pointsPerBattery: 20, matchBoards: 3, volume: 0.4,
    p1Color: '#35d0ff', p2Color: '#ff8a3d', goldColor: '#ffcf3a', zapColor: '#ff3b5c', bgColor: '#07131f'
  };
  const LIM = {
    goldCount: [3, 12, 1], zapCount: [0, 6, 1], batteries: [2, 15, 1], maxNumber: [1, 6, 1],
    rumbleStrength: [0, 1, 0], pointsGold: [0, 1000, 1], pointsWin: [0, 10000, 1], pointsPerBattery: [0, 1000, 1],
    matchBoards: [1, 20, 1], volume: [0, 1, 0]
  };
  const T = Object.assign({}, DEF);
  let tuningWarn = '';
  function applyTuning(obj) {
    const bad = [];
    for (const k in DEF) {
      let v = obj ? obj[k] : undefined;
      if (v === undefined) { T[k] = DEF[k]; continue; }
      if (typeof v !== typeof DEF[k]) { bad.push(k); T[k] = DEF[k]; continue; }
      if (LIM[k]) {
        if (!isFinite(v)) { bad.push(k); v = DEF[k]; }
        const c = Math.min(LIM[k][1], Math.max(LIM[k][0], LIM[k][2] ? Math.round(v) : v));
        if (c !== v) bad.push(k);
        v = c;
      } else if (typeof v === 'string' && !/^#[0-9a-f]{3,8}$/i.test(v)) { bad.push(k); v = DEF[k]; }
      T[k] = v;
    }
    if (T.goldCount + T.zapCount > N - 4) { T.zapCount = Math.max(0, N - 4 - T.goldCount); bad.push('zapCount'); }
    tuningWarn = bad.length ? 'tuning.json: fixed ' + bad.join(', ') : '';
  }
  function loadTuning() {
    return fetch('tuning.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.json()).then(applyTuning)
      .catch(() => { tuningWarn = 'tuning.json could not be read, using defaults'; });
  }
  window.liveTuning = true;
  window.addEventListener('tuning-changed', loadTuning);

  // ---------- sound (generated, small) ----------
  let ac = null;
  function unlock() {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
  }
  function tone(freq, dur, type, vol, delay, slide) {
    if (!ac || T.volume <= 0) return;
    const t0 = ac.currentTime + (delay || 0);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, (vol || 0.3) * T.volume), t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  const sfx = {
    move() { tone(520, 0.05, 'triangle', 0.12); },
    go() { tone(440, 0.09, 'triangle', 0.3); tone(660, 0.14, 'triangle', 0.3, 0.09); },
    gold() { tone(660, 0.12, 'sine', 0.4); tone(880, 0.12, 'sine', 0.4, 0.1); tone(1320, 0.3, 'sine', 0.35, 0.2); },
    blank() { tone(220, 0.25, 'triangle', 0.35, 0, 150); },
    zap() { tone(180, 0.45, 'sawtooth', 0.35, 0, 60); tone(90, 0.45, 'square', 0.2); },
    win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.25, 'triangle', 0.35, i * 0.11)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'triangle', 0.3, i * 0.16)); },
    join() { tone(700, 0.1, 'sine', 0.3); tone(1050, 0.15, 'sine', 0.3, 0.08); }
  };

  // ---------- input ----------
  // Actions: a, b, x, y, start, minus (LB), plus (RB), peek (LT/RT, held). Button 8 (View) is never read.
  const PADMAP = { a: [0], b: [1], x: [2], y: [3], minus: [4], plus: [5], peek: [6, 7], start: [9] };
  const KB = [
    { a: ['Space'], b: ['KeyQ'], x: ['KeyF'], y: ['KeyR'], minus: ['KeyZ'], plus: ['KeyC'], peek: ['KeyE'], start: ['Escape'],
      up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
    { a: ['Enter', 'NumpadEnter'], b: ['Slash'], x: ['KeyL'], y: ['KeyK'], minus: ['Comma'], plus: ['Period'], peek: ['ShiftRight'], start: ['Escape'],
      up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }
  ];
  const keysDown = new Set(), keysJust = new Set();
  window.addEventListener('keydown', e => {
    if (/^(Arrow|Space|Enter|Slash|Escape|Key[WASDQEZCRFLK]|Comma|Period|ShiftRight|NumpadEnter)/.test(e.code)) e.preventDefault();
    if (!e.repeat) keysJust.add(e.code);
    keysDown.add(e.code); unlock();
  });
  window.addEventListener('keyup', e => keysDown.delete(e.code));
  window.addEventListener('blur', () => keysDown.clear());

  let fakePads = null;
  let pads = {};          // index -> { down[], just[], ax, ay }
  const prevDown = {};
  const moveRep = {};     // device key -> { dir, t }
  function rawPads() {
    try { return fakePads ? fakePads() : (navigator.getGamepads ? navigator.getGamepads() : []); } catch (e) { return []; }
  }
  function pollPads() {
    const list = rawPads() || [];
    const next = {};
    for (let i = 0; i < list.length; i++) {
      const gp = list[i];
      if (!gp || gp.connected === false) continue;
      const idx = typeof gp.index === 'number' ? gp.index : i;
      const pv = prevDown[idx] || [];
      const d = [], j = [];
      for (let b = 0; b < 17; b++) {
        const bt = gp.buttons && gp.buttons[b];
        const isDown = b === 8 ? false : !!(bt && (bt.pressed || bt.value > 0.5));
        d[b] = isDown; j[b] = isDown && !pv[b];
        if (j[b]) unlock();
      }
      prevDown[idx] = d;
      next[idx] = { down: d, just: j, ax: Number(gp.axes && gp.axes[0]) || 0, ay: Number(gp.axes && gp.axes[1]) || 0 };
    }
    for (const k in prevDown) if (!next[k]) delete prevDown[k];
    pads = next;
  }
  const devKey = d => d.type + d.idx;
  const devAlive = d => d.type === 'kb' || !!pads[d.idx];
  function just(d, act) {
    if (!d) return false;
    if (d.type === 'kb') return KB[d.idx][act].some(c => keysJust.has(c));
    const p = pads[d.idx]; return !!p && PADMAP[act].some(b => p.just[b]);
  }
  function held(d, act) {
    if (!d) return false;
    if (d.type === 'kb') return KB[d.idx][act].some(c => keysDown.has(c));
    const p = pads[d.idx]; return !!p && PADMAP[act].some(b => p.down[b]);
  }
  function moveDir(d, dt) {   // returns [dx, dy] once per step, with auto-repeat
    let dx = 0, dy = 0;
    if (d.type === 'kb') {
      const k = KB[d.idx];
      dx = (keysDown.has(k.right) ? 1 : 0) - (keysDown.has(k.left) ? 1 : 0);
      dy = (keysDown.has(k.down) ? 1 : 0) - (keysDown.has(k.up) ? 1 : 0);
    } else {
      const p = pads[d.idx]; if (!p) return [0, 0];
      dx = (p.down[15] || p.ax > 0.55 ? 1 : 0) - (p.down[14] || p.ax < -0.55 ? 1 : 0);
      dy = (p.down[13] || p.ay > 0.55 ? 1 : 0) - (p.down[12] || p.ay < -0.55 ? 1 : 0);
    }
    if (dx && dy) { if (d.type === 'pad' && Math.abs(pads[d.idx].ay) > Math.abs(pads[d.idx].ax)) dx = 0; else dy = 0; }
    const key = devKey(d), dir = dx + ',' + dy;
    const m = moveRep[key] || (moveRep[key] = { dir: '0,0', t: 0 });
    if (dir === '0,0') { m.dir = dir; return [0, 0]; }
    if (dir !== m.dir) { m.dir = dir; m.t = 0.32; return [dx, dy]; }
    m.t -= dt;
    if (m.t <= 0) { m.t = 0.13; return [dx, dy]; }
    return [0, 0];
  }
  function anyNewDevice(act) {   // a device pressing `act` that no player holds yet
    const used = G.players.map(devKey);
    for (const i in pads) if (PADMAP[act].some(b => pads[i].just[b]) && !used.includes('pad' + i)) return { type: 'pad', idx: Number(i) };
    for (let k = 0; k < 2; k++) if (KB[k][act].some(c => keysJust.has(c)) && !used.includes('kb' + k)) return { type: 'kb', idx: k };
    return null;
  }

  // ---------- rumble: the secret channel to the hinter ----------
  function buzz(dev, kind) {
    if (!T.rumbleHints || T.rumbleStrength <= 0 || !dev || dev.type !== 'pad' || kind === BLANK) return;
    const fire = (strong, weak, ms) => {
      try {
        const gp = (rawPads() || [])[dev.idx];
        const va = gp && gp.vibrationActuator;
        if (va && va.playEffect) {
          const r = va.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: strong * T.rumbleStrength, weakMagnitude: weak * T.rumbleStrength });
          if (r && r.catch) r.catch(() => {});
        }
      } catch (e) { /* no rumble on this pad */ }
    };
    if (kind === GOLD) fire(0, 1, 260);                                  // one smooth light buzz
    else { fire(1, 0.3, 90); setTimeout(() => { if (G.phase === 'clue') fire(1, 0.3, 90); }, 190); }   // two hard knocks
  }

  // ---------- game state ----------
  const G = {
    scene: 'title', resume: 'playing', players: [], phase: 'handoff',
    words: [], kind: [], shown: [], flip: [],
    hinter: 0, board: 0, batteries: 0, found: 0, number: 2, picksLeft: 0, picksMade: 0,
    cur: [[2, 2], [2, 2]], score: 0, wins: 0, losses: 0, streak: 0,
    timer: 0, after: '', lastKind: 0, endWon: false, endBonus: 0, matchDone: false,
    toast: null, time: 0, lost: -1
  };
  const scoring = () => { try { return localStorage.getItem('tvgames.scoring') === 'match' ? 'match' : 'endless'; } catch (e) { return 'endless'; } };
  const guesser = () => 1 - G.hinter;
  const pColor = i => (i === 0 ? T.p1Color : T.p2Color);
  const goldLeft = () => G.kind.filter((k, i) => k === GOLD && !G.shown[i]).length;
  const goldTotal = () => G.kind.filter(k => k === GOLD).length;
  const cellOf = c => c[1] * COLS + c[0];

  function pickWords() {
    let used = [];
    try { used = JSON.parse(localStorage.getItem('rumbleHints.used') || '[]'); } catch (e) { used = []; }
    if (!Array.isArray(used)) used = [];
    let pool = window.RH_WORDS.filter(w => !used.includes(w));
    if (pool.length < N) { used = []; pool = window.RH_WORDS.slice(); }
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    const out = pool.slice(0, N);
    try { localStorage.setItem('rumbleHints.used', JSON.stringify(used.concat(out))); } catch (e) { /* fine */ }
    return out;
  }
  function newBoard() {
    G.board++;
    G.words = pickWords();
    const kinds = [];
    for (let i = 0; i < N; i++) kinds.push(i < T.goldCount ? GOLD : i < T.goldCount + T.zapCount ? ZAP : BLANK);
    for (let i = N - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = kinds[i]; kinds[i] = kinds[j]; kinds[j] = t; }
    G.kind = kinds; G.shown = kinds.map(() => false); G.flip = kinds.map(() => 0);
    G.batteries = T.batteries; G.found = 0; G.number = 2; G.picksLeft = 0; G.picksMade = 0;
    G.cur = [[2, 2], [2, 2]];
    G.phase = 'handoff'; G.timer = 0; G.toast = null; G.endWon = false; G.endBonus = 0;
  }
  function newGame() {
    G.board = 0; G.score = 0; G.wins = 0; G.losses = 0; G.streak = 0; G.hinter = 0; G.matchDone = false;
    newBoard(); G.scene = 'playing';
  }
  function toTitle() { G.scene = 'title'; G.players = []; G.toast = null; }
  function say(text, color) { G.toast = { text: text, color: color, t: 1.6 }; }

  function startClue() {
    G.phase = 'clue';
    G.number = Math.max(1, Math.min(G.number, T.maxNumber, goldLeft()));
    buzzCell();
  }
  function buzzCell() {
    const i = cellOf(G.cur[G.hinter]);
    if (!G.shown[i]) buzz(G.players[G.hinter], G.kind[i]);
  }
  function startGuess() {
    G.phase = 'guess'; G.picksMade = 0;
    G.picksLeft = Math.min(G.number + (T.bonusPick ? 1 : 0), G.shown.filter(s => !s).length);
    sfx.go();
  }
  function pick(i) {
    if (G.shown[i]) return;
    G.shown[i] = true; G.flip[i] = 1; G.picksLeft--; G.picksMade++;
    const k = G.kind[i]; G.lastKind = k;
    if (k === GOLD) {
      G.found++; G.score += T.pointsGold; sfx.gold();
      if (goldLeft() === 0) { G.after = 'win'; say('ALL THE GOLD!', T.goldColor); }
      else if (G.picksLeft <= 0) { G.after = 'endTurn'; say('Gold! Out of picks.', T.goldColor); }
      else { G.after = 'continue'; say('Gold! Keep going.', T.goldColor); }
    } else if (k === ZAP) {
      sfx.zap(); G.after = 'endTurn'; say('ZAP! That costs an extra battery.', T.zapColor);
    } else { sfx.blank(); G.after = 'endTurn'; say('Nothing there. Turn over.', '#9fb3c8'); }
    G.phase = 'reveal'; G.timer = 1.25;
  }
  function endTurn() {
    G.batteries -= 1 + (G.lastKind === ZAP ? 1 : 0);
    G.lastKind = BLANK;
    if (G.batteries <= 0) { G.batteries = 0; finish(false); } else startClue();
  }
  function finish(won) {
    G.phase = 'end'; G.endWon = won; G.timer = 0;
    if (won) {
      G.endBonus = T.pointsWin + G.batteries * T.pointsPerBattery;
      G.score += G.endBonus; G.wins++; G.streak++; sfx.win();
    } else { G.endBonus = 0; G.losses++; G.streak = 0; sfx.lose(); }
    G.matchDone = scoring() === 'match' && G.wins >= T.matchBoards;
  }
  function nextBoard() {
    if (G.matchDone) { const p = G.players; newGame(); G.players = p; return; }
    G.hinter = 1 - G.hinter; newBoard();
  }

  // ---------- update ----------
  function moveCursor(pi, dt) {
    const d = moveDir(G.players[pi], dt);
    if (!d[0] && !d[1]) return false;
    const c = G.cur[pi];
    c[0] = (c[0] + d[0] + COLS) % COLS; c[1] = (c[1] + d[1] + ROWS) % ROWS;
    sfx.move(); return true;
  }
  function update(dt) {
    G.time += dt;
    if (G.toast) { G.toast.t -= dt; if (G.toast.t <= 0) G.toast = null; }
    for (let i = 0; i < G.flip.length; i++) if (G.flip[i] > 0) G.flip[i] = Math.max(0, G.flip[i] - dt * 2.5);

    if (G.scene === 'title') {
      const d = G.players.length < 2 ? anyNewDevice('a') : null;
      if (d) { G.players.push(d); sfx.join(); return; }
      for (let i = G.players.length - 1; i >= 0; i--) if (just(G.players[i], 'b')) { G.players.splice(i, 1); return; }
      if (G.players.length === 2 && G.players.some(p => just(p, 'start') || just(p, 'a'))) newGame();
      return;
    }

    // a controller went away: wait for A on any free one
    G.lost = G.players.findIndex(p => !devAlive(p));
    if (G.lost >= 0) {
      const d = anyNewDevice('a');
      if (d) { G.players[G.lost] = d; G.lost = -1; }
      return;
    }

    if (G.players.some(p => just(p, 'start'))) { hooks.pause(); return; }
    if (G.scene === 'paused') {
      if (G.players.some(p => just(p, 'y'))) { const p = G.players; newGame(); G.players = p; }
      else if (G.players.some(p => just(p, 'b'))) toTitle();
      return;
    }
    if (G.scene !== 'playing' && G.scene !== 'over') return;

    const hin = G.players[G.hinter], gue = G.players[guesser()];
    if (G.phase === 'handoff') {
      if (just(hin, 'a')) startClue();
    } else if (G.phase === 'clue') {
      if (moveCursor(G.hinter, dt)) buzzCell();
      if (just(hin, 'x')) buzzCell();
      const max = Math.min(T.maxNumber, goldLeft());
      if (just(hin, 'plus')) { G.number = Math.min(max, G.number + 1); sfx.move(); }
      if (just(hin, 'minus')) { G.number = Math.max(1, G.number - 1); sfx.move(); }
      if (just(hin, 'a') && !held(hin, 'peek')) startGuess();
    } else if (G.phase === 'guess') {
      moveCursor(guesser(), dt);
      if (just(gue, 'a')) pick(cellOf(G.cur[guesser()]));
      else if (just(gue, 'b') && G.picksMade > 0) { say('Stopped. Turn over.', '#9fb3c8'); G.lastKind = BLANK; endTurn(); }
    } else if (G.phase === 'reveal') {
      G.timer -= dt;
      if (G.timer <= 0) {
        if (G.after === 'win') finish(true);
        else if (G.after === 'continue') G.phase = 'guess';
        else endTurn();
      }
    } else if (G.phase === 'end') {
      G.timer += dt;
      if (G.timer > 1.2 && G.players.some(p => just(p, 'a'))) nextBoard();
    }
    G.scene = (G.phase === 'end' && G.matchDone) ? 'over' : 'playing';
  }

  // ---------- drawing ----------
  const FONT = '"Segoe UI", "Trebuchet MS", system-ui, sans-serif';
  const GX = 118, GY = 178, TW = 324, TH = 138, GAP = 16;
  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function text(s, x, y, size, color, align, weight) {
    ctx.font = (weight || 700) + ' ' + size + 'px ' + FONT; ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }
  function fitText(s, x, y, size, maxW, color, weight) {
    ctx.font = (weight || 800) + ' ' + size + 'px ' + FONT;
    while (size > 18 && ctx.measureText(s).width > maxW) { size -= 2; ctx.font = (weight || 800) + ' ' + size + 'px ' + FONT; }
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s, x, y);
  }
  function star(x, y, r, color) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  }
  function bolt(x, y, r, color) {
    ctx.beginPath();
    [[0.15, -1], [-0.6, 0.15], [-0.05, 0.15], [-0.25, 1], [0.6, -0.2], [0.05, -0.2]].forEach(p => ctx.lineTo(x + p[0] * r, y + p[1] * r));
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  }
  function battery(x, y, on) {
    ctx.lineWidth = 4; ctx.strokeStyle = on ? '#7dffb0' : '#31485c';
    rr(x, y, 44, 24, 5); ctx.stroke();
    ctx.fillStyle = on ? '#7dffb0' : '#31485c'; ctx.fillRect(x + 46, y + 7, 5, 10);
    if (on) { rr(x + 5, y + 5, 34, 14, 2); ctx.fill(); }
  }
  function background() {
    ctx.fillStyle = T.bgColor; ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H * 0.45, 100, W / 2, H * 0.45, 1100);
    g.addColorStop(0, 'rgba(60,140,190,0.20)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(120,200,255,0.05)'; ctx.lineWidth = 3;   // quiet ripple rings
    for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(W / 2, H * 0.45, 160 + i * 150 + (G.time * 12) % 150, 0, 7); ctx.stroke(); }
  }
  function drawTile(i, secret) {
    const cx = i % COLS, cy = Math.floor(i / COLS);
    const x = GX + cx * (TW + GAP), y = GY + cy * (TH + GAP);
    const k = G.kind[i], shown = G.shown[i], pop = G.flip[i];
    ctx.save();
    if (pop > 0) { const s = 1 + Math.sin(pop * Math.PI) * 0.09; ctx.translate(x + TW / 2, y + TH / 2); ctx.scale(s, s); ctx.translate(-x - TW / 2, -y - TH / 2); }
    let fill = '#12314a', ink = '#eef7ff', edge = 'rgba(140,210,255,0.28)', lw = 3;
    if (shown) {
      if (k === GOLD) { fill = T.goldColor; ink = '#3a2a00'; edge = '#fff2b8'; }
      else if (k === ZAP) { fill = T.zapColor; ink = '#fff'; edge = '#ffc1cb'; }
      else { fill = '#141d28'; ink = '#4d6176'; edge = 'rgba(120,140,160,0.15)'; }
    } else if (secret && k !== BLANK) { edge = k === GOLD ? T.goldColor : T.zapColor; lw = 9; fill = k === GOLD ? '#3d3413' : '#421623'; }
    else if (secret) { fill = '#0d2233'; ink = '#8aa3b8'; }
    rr(x, y, TW, TH, 22); ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = lw; ctx.strokeStyle = edge; ctx.stroke();
    fitText(G.words[i].toUpperCase(), x + TW / 2, y + TH / 2 + 2, 46, TW - 96, ink);
    if ((shown || secret) && k === GOLD) star(x + 36, y + 36, 20, shown ? '#7a5a00' : T.goldColor);
    if ((shown || secret) && k === ZAP) bolt(x + 36, y + 38, 22, shown ? '#fff' : T.zapColor);
    ctx.restore();
  }
  function drawCursor(pi) {
    const c = G.cur[pi], x = GX + c[0] * (TW + GAP), y = GY + c[1] * (TH + GAP);
    const p = 5 + Math.sin(G.time * 6) * 3;
    ctx.lineWidth = 9; ctx.strokeStyle = pColor(pi); ctx.shadowColor = pColor(pi); ctx.shadowBlur = 26;
    rr(x - p, y - p, TW + p * 2, TH + p * 2, 26); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.fillStyle = pColor(pi); rr(x + TW - 70, y - p - 20, 64, 36, 10); ctx.fill();
    text('P' + (pi + 1), x + TW - 38, y - p - 1, 26, '#06121c', 'center', 900);
  }
  function hud() {
    text('RUMBLE HINTS', 118, 62, 40, '#eaf6ff', 'left', 900);
    text('Board ' + G.board + (scoring() === 'match' ? '  -  first to ' + T.matchBoards + ' wins' : '  -  endless'), 118, 112, 26, '#7f9bb3', 'left', 600);
    text('BATTERIES', 600, 50, 22, '#7f9bb3', 'left', 700);
    for (let i = 0; i < T.batteries; i++) battery(600 + i * 62, 80, i < G.batteries);
    const gt = goldTotal();
    text('GOLD', 1130, 50, 22, '#7f9bb3', 'left', 700);
    for (let i = 0; i < gt; i++) star(1146 + i * 44, 94, 17, i < G.found ? T.goldColor : '#2c4155');
    text('TEAM SCORE', W - 118, 50, 22, '#7f9bb3', 'right', 700);
    text(String(G.score), W - 118, 98, 54, '#eaf6ff', 'right', 900);
    text('won ' + G.wins + '  lost ' + G.losses + (G.streak > 1 ? '  streak ' + G.streak : ''), W - 118, 146, 22, '#7f9bb3', 'right', 600);
  }
  function bottomBar(lines, color) {
    rr(118, 962, W - 236, 96, 22); ctx.fillStyle = 'rgba(8,22,34,0.92)'; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = color; ctx.stroke();
    if (lines.length === 1) fitText(lines[0], W / 2, 1011, 38, W - 300, '#eef7ff', 700);
    else { fitText(lines[0], W / 2, 991, 36, W - 300, '#eef7ff', 800); fitText(lines[1], W / 2, 1035, 29, W - 300, '#9fb3c8', 600); }
  }
  function card(w, h) {
    ctx.fillStyle = 'rgba(3,10,16,0.78)'; ctx.fillRect(0, 0, W, H);
    rr((W - w) / 2, (H - h) / 2, w, h, 36); ctx.fillStyle = '#0d2233'; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(140,210,255,0.45)'; ctx.stroke();
  }
  function drawTitle() {
    text('RUMBLE HINTS', W / 2, 190, 150, '#eaf6ff', 'center', 900);
    text('A two-player team game. One of you hints, one of you guesses.', W / 2, 300, 40, '#9fd8ff', 'center', 600);
    const rows = [
      ['star', 'The HINTER feels the gold words: their controller buzzes on them. Or they peek.'],
      ['say', 'The hinter says ONE word out loud that links some gold words.'],
      ['pick', 'The GUESSER picks words. Gold keeps the turn going. A blank ends it.'],
      ['bolt', 'A zap burns an extra battery. Find all the gold before they run out.']
    ];
    rows.forEach((r, i) => {
      const y = 400 + i * 78;
      if (r[0] === 'star') star(190, y, 22, T.goldColor); else if (r[0] === 'bolt') bolt(190, y, 24, T.zapColor);
      else { ctx.beginPath(); ctx.arc(190, y, 14, 0, 7); ctx.fillStyle = r[0] === 'say' ? T.p1Color : T.p2Color; ctx.fill(); }
      ctx.font = '600 38px ' + FONT; ctx.fillStyle = '#d7e8f5'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      
      ctx.fillText(r[1], 240, y);
    });
    for (let i = 0; i < 2; i++) {
      const x = W / 2 - 420 + i * 440, y = 740, on = !!G.players[i];
      rr(x, y, 400, 150, 28); ctx.fillStyle = on ? pColor(i) : '#0d2233'; ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = pColor(i); ctx.stroke();
      text('PLAYER ' + (i + 1), x + 200, y + 50, 40, on ? '#06121c' : pColor(i), 'center', 900);
      text(on ? (i === 0 ? 'hints first' : 'guesses first') : 'press A to join', x + 200, y + 105, 30, on ? '#06121c' : '#9fb3c8', 'center', 600);
    }
    const ready = G.players.length === 2;
    text(ready ? 'Press A or Start to play' : 'Two controllers needed. B leaves.', W / 2, 960, 40,
      ready ? (Math.sin(G.time * 5) > -0.3 ? '#eaf6ff' : '#6f8aa0') : '#7f9bb3', 'center', 800);
    text('Roles swap every board.', W / 2, 1020, 26, '#5f7a90', 'center', 600);
  }
  function draw() {
    background();
    if (G.scene === 'title') { drawTitle(); return warn(); }
    const hin = G.players[G.hinter];
    const peeking = G.phase === 'clue' && held(hin, 'peek') && G.scene !== 'paused';
    const secret = peeking || G.phase === 'end';
    hud();
    for (let i = 0; i < N; i++) drawTile(i, secret);
    const hn = 'P' + (G.hinter + 1), gn = 'P' + (guesser() + 1);
    if (G.phase === 'clue') {
      drawCursor(G.hinter);
      if (peeking) bottomBar(['SECRET MAP SHOWING.  ' + gn + ': EYES SHUT!', 'Star = gold.  Bolt = zap, stay away from those.  Let go of the trigger before ' + gn + ' looks.'], T.zapColor);
      else bottomBar([hn + ': say ONE word out loud for  ' + G.number + '  gold word' + (G.number > 1 ? 's' : '') + ',  then press A',
        'LB / RB = number.   Buzz = gold, two knocks = zap (X feels again).   Hold a trigger to peek while ' + gn + ' looks away.'], pColor(G.hinter));
    } else if (G.phase === 'guess' || G.phase === 'reveal') {
      drawCursor(guesser());
      bottomBar([gn + ': the hint is for  ' + G.number + '.   A = pick a word   (' + Math.max(0, G.picksLeft) + ' pick' + (G.picksLeft === 1 ? '' : 's') + ' left)',
        G.picksMade > 0 ? 'B = stop and keep it safe.   ' + hn + ': poker face.' : 'You must pick at least one.   ' + hn + ': poker face.'], pColor(guesser()));
    }
    if (G.toast && G.phase !== 'end') {
      const a = Math.min(1, G.toast.t * 3);
      ctx.globalAlpha = a; ctx.font = '900 54px ' + FONT;
      const w = ctx.measureText(G.toast.text).width + 90;
      rr((W - w) / 2, 482, w, 104, 26); ctx.fillStyle = 'rgba(4,12,20,0.94)'; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = G.toast.color; ctx.stroke();
      text(G.toast.text, W / 2, 536, 54, G.toast.color, 'center', 900); ctx.globalAlpha = 1;
    }
    if (G.phase === 'handoff') {
      card(1240, 560);
      text('BOARD ' + G.board, W / 2, 330, 34, '#7f9bb3', 'center', 800);
      text(hn + ' GIVES THE HINTS', W / 2, 410, 76, pColor(G.hinter), 'center', 900);
      text(gn + ' GUESSES', W / 2, 500, 76, pColor(guesser()), 'center', 900);
      text(T.goldCount + ' gold words, ' + T.zapCount + ' zaps, ' + T.batteries + ' batteries (one per hint).', W / 2, 600, 34, '#d7e8f5', 'center', 600);
      text('Hints are one word, said out loud. No pointing, no faces.', W / 2, 650, 30, '#9fb3c8', 'center', 600);
      text(hn + ': press A when you are both ready', W / 2, 740, 40, Math.sin(G.time * 5) > -0.3 ? '#eaf6ff' : '#6f8aa0', 'center', 800);
    }
    if (G.phase === 'end' && G.timer > 0.9) {
      rr(118, 944, W - 236, 124, 26); ctx.fillStyle = 'rgba(4,12,20,0.97)'; ctx.fill();
      ctx.lineWidth = 6; ctx.strokeStyle = G.endWon ? T.goldColor : T.zapColor; ctx.stroke();
      const big = G.matchDone ? 'TEAM WINS THE MATCH!' : G.endWon ? 'ALL THE GOLD FOUND!' : 'OUT OF BATTERIES';
      text(big, 160, 1006, 50, G.endWon ? T.goldColor : T.zapColor, 'left', 900);
      text(G.endWon ? 'Bonus +' + G.endBonus + '  (' + G.batteries + ' batter' + (G.batteries === 1 ? 'y' : 'ies') + ' to spare).   Team score ' + G.score
        : 'You found ' + G.found + ' of ' + goldTotal() + '.   Team score ' + G.score, W - 160, 982, 32, '#eaf6ff', 'right', 700);
      text(G.matchDone ? 'Press A for a new match' : 'Press A for the next board.  P' + (guesser() + 1) + ' hints next.', W - 160, 1030, 30,
        Math.sin(G.time * 5) > -0.3 ? '#9fd8ff' : '#55708a', 'right', 700);
    }
    if (G.lost >= 0) {
      card(1100, 300);
      text('PLAYER ' + (G.lost + 1) + ' CONTROLLER LOST', W / 2, 500, 60, pColor(G.lost), 'center', 900);
      text('Press A on any free controller to carry on', W / 2, 590, 36, '#d7e8f5', 'center', 600);
    } else if (G.scene === 'paused') {
      card(900, 420);
      text('PAUSED', W / 2, 420, 90, '#eaf6ff', 'center', 900);
      text('Start = carry on', W / 2, 530, 40, '#d7e8f5', 'center', 600);
      text('Y = new game (score back to 0)', W / 2, 590, 40, '#d7e8f5', 'center', 600);
      text('B = back to the title', W / 2, 650, 40, '#d7e8f5', 'center', 600);
    }
    warn();
  }
  function warn() {
    if (!tuningWarn) return;
    ctx.fillStyle = '#b3152f'; ctx.fillRect(0, 0, W, 34); text(tuningWarn, W / 2, 18, 22, '#fff', 'center', 700);
  }

  // ---------- hooks for test scripts ----------
  const hooks = window.gameHooks = {
    pause() {
      if (G.scene === 'playing' || G.scene === 'over') { G.resume = G.scene; G.scene = 'paused'; }
      else if (G.scene === 'paused') G.scene = G.resume;
    },
    resume() { if (G.scene === 'paused') G.scene = G.resume; },
    restart() { if (G.players.length === 2) { const p = G.players; newGame(); G.players = p; } else toTitle(); },
    state() {
      return { scene: G.scene, scores: [G.score, G.score], round: G.board, scoring: scoring(), target: T.matchBoards,
        phase: G.phase, hinter: G.hinter, batteries: G.batteries, found: G.found, gold: goldTotal(), wins: G.wins, losses: G.losses };
    },
    saveState() {
      const s = { version: VERSION };
      ['scene', 'resume', 'players', 'phase', 'words', 'kind', 'shown', 'hinter', 'board', 'batteries', 'found', 'number', 'picksLeft', 'picksMade',
        'cur', 'score', 'wins', 'losses', 'streak', 'timer', 'after', 'lastKind', 'endWon', 'endBonus', 'matchDone'].forEach(k => { s[k] = G[k]; });
      return JSON.parse(JSON.stringify(s));
    },
    loadState(s) {
      const bad = m => { throw new Error('Rumble Hints save does not fit: ' + m); };
      if (!s || s.version !== VERSION) bad('version');
      if (!['title', 'playing', 'paused', 'over'].includes(s.scene)) bad('scene');
      if (!['handoff', 'clue', 'guess', 'reveal', 'end'].includes(s.phase)) bad('phase');
      if (!Array.isArray(s.players) || s.players.length > 2 || s.players.some(p => !p || !['pad', 'kb'].includes(p.type) || typeof p.idx !== 'number')) bad('players');
      if (s.scene !== 'title') {
        if (s.players.length !== 2) bad('players');
        for (const k of ['words', 'kind', 'shown']) if (!Array.isArray(s[k]) || s[k].length !== N) bad(k);
        if (s.words.some(w => typeof w !== 'string') || s.kind.some(k => ![0, 1, 2].includes(k))) bad('board');
        if (!Array.isArray(s.cur) || s.cur.length !== 2 || s.cur.some(c => !Array.isArray(c) || !(c[0] >= 0 && c[0] < COLS && c[1] >= 0 && c[1] < ROWS))) bad('cursors');
        for (const k of ['hinter', 'board', 'batteries', 'found', 'number', 'picksLeft', 'picksMade', 'score', 'wins', 'losses', 'streak', 'timer', 'lastKind', 'endBonus'])
          if (typeof s[k] !== 'number' || !isFinite(s[k])) bad(k);
        if (s.hinter !== 0 && s.hinter !== 1) bad('hinter');
      }
      const c = JSON.parse(JSON.stringify(s)); delete c.version;
      Object.assign(G, c);
      G.shown = (G.shown || []).map(Boolean); G.flip = G.shown.map(() => 0); G.toast = null; G.lost = -1;
      if (G.scene === 'playing' || G.scene === 'over') { G.resume = G.scene; G.scene = 'paused'; }
    }
  };

  // ---------- loop ----------
  let last = 0, manual = false;
  function step(dt) { pollPads(); update(dt); keysJust.clear(); }
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    if (!manual) step(dt);
    draw();
    requestAnimationFrame(frame);
  }
  function fit() {
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    cv.style.width = Math.floor(W * s) + 'px'; cv.style.height = Math.floor(H * s) + 'px';
  }
  window.addEventListener('resize', fit); fit();
  window.rhDebug = {
    G: G, T: T,
    advance(sec) { manual = true; for (let t = 0; t < sec; t += 1 / 60) step(1 / 60); },
    auto() { manual = false; },
    setFakePads(fn) { fakePads = fn; },
    kinds() { return G.kind.slice(); }
  };
  loadTuning().then(() => requestAnimationFrame(frame));
})();
