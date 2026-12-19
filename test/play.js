// Rumble Hints: headless, muted play-through with two fake controllers. Checks rules and takes screenshots.
// Usage: PWCORE=<dir>/node_modules/playwright-core node test/play.js [gameDir] [outDir]
const { chromium } = require(process.env.PWCORE || 'playwright-core');
const http = require('http'), fs = require('fs'), path = require('path');
const dir = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const out = process.argv[3] || '/tmp';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const srv = http.createServer((q, r) => {
  const f = path.join(dir, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : 'text/javascript' }); r.end(b); });
}).listen(0, async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--mute-audio'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.addInitScript(() => {
    window.__buzz = [];
    const mk = i => ({ index: i, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      vibrationActuator: { playEffect: (t, o) => { window.__buzz.push([i, o.strongMagnitude > 0.5 ? 'zap' : 'gold']); return Promise.resolve(); } } });
    window.__pads = [mk(0), mk(1)];
    navigator.getGamepads = () => window.__pads;
  });
  await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await p.waitForTimeout(600);
  // manual stepping: press = one frame down, a few frames up
  const press = (i, btn) => p.evaluate(([i, btn]) => { __pads[i].buttons[btn].pressed = true; rhDebug.advance(0.02); __pads[i].buttons[btn].pressed = false; rhDebug.advance(0.05); }, [i, btn]);
  const adv = s => p.evaluate(s => rhDebug.advance(s), s);
  const st = () => p.evaluate(() => Object.assign(gameHooks.state(), { cur: rhDebug.G.cur, number: rhDebug.G.number, picksLeft: rhDebug.G.picksLeft, score: rhDebug.G.score }));
  const shot = async n => { await p.waitForTimeout(120); await p.screenshot({ path: path.join(out, n + '.png') }); };
  const goTo = (pi, pad, cell) => p.evaluate(([pi, cell]) => { rhDebug.G.cur[pi] = [cell % 5, Math.floor(cell / 5)]; }, [pi, cell]);
  const cellOfKind = (k, n) => p.evaluate(([k, n]) => { const G = rhDebug.G; const a = []; G.kind.forEach((x, i) => { if (x === k && !G.shown[i]) a.push(i); }); return a[n || 0]; }, [k, n || 0]);

  await adv(0.1); await shot('01-title');
  await press(0, 8); ok((await st()).scene === 'title' && (await p.evaluate(() => rhDebug.G.players.length)) === 0, 'View button does nothing');
  await press(0, 0); await press(1, 0); await shot('02-joined');
  ok((await p.evaluate(() => rhDebug.G.players.length)) === 2, 'two pads joined');
  await press(0, 9);
  let s = await st(); ok(s.scene === 'playing' && s.phase === 'handoff' && s.round === 1, 'start -> handoff card');
  await shot('03-handoff');
  await press(1, 0); ok((await st()).phase === 'handoff', 'guesser cannot skip the handoff');
  await press(0, 0); ok((await st()).phase === 'clue', 'hinter A -> clue phase');
  await shot('04-clue');
  // rumble: walk the hinter over every cell with the d-pad, compare buzzes with the key
  await p.evaluate(() => { __buzz.length = 0; rhDebug.G.cur[0] = [0, 0]; });
  const felt = await p.evaluate(() => {
    const G = rhDebug.G, res = [];
    for (let y = 0; y < 5; y++) { for (let x = 0; x < 5; x++) {
      __buzz.length = 0; __pads[0].buttons[2].pressed = true; rhDebug.advance(0.02); __pads[0].buttons[2].pressed = false; rhDebug.advance(0.02);
      res.push(__buzz.length ? __buzz[0][1] : 'none');
      __pads[0].buttons[15].pressed = true; rhDebug.advance(0.02); __pads[0].buttons[15].pressed = false; rhDebug.advance(0.02); }
      __pads[0].buttons[13].pressed = true; rhDebug.advance(0.02); __pads[0].buttons[13].pressed = false; rhDebug.advance(0.02); }
    return res.map((r, i) => r === ['none', 'gold', 'zap'][G.kind[i]]).every(Boolean) && __buzz.every(z => z[0] === 0);
  });
  ok(felt, 'rumble matches the key on all 25 words, only on the hinter pad');
  await p.evaluate(() => { __pads[0].buttons[7].pressed = true; rhDebug.advance(0.05); });
  await shot('05-peek');
  await press(0, 0); ok((await st()).phase === 'clue', 'A ignored while peeking');
  await p.evaluate(() => { __pads[0].buttons[7].pressed = false; rhDebug.advance(0.05); });
  await press(0, 5); await press(0, 5); await press(0, 5); await press(0, 5); ok((await st()).number === 4, 'RB raises the number to the max 4');
  await press(0, 4); await press(0, 4); ok((await st()).number === 2, 'LB lowers it');
  await press(0, 0); s = await st(); ok(s.phase === 'guess' && s.picksLeft === 3, 'hint for 2 -> 3 picks (bonus pick)');
  await press(1, 1); ok((await st()).phase === 'guess', 'cannot stop before one pick');
  await goTo(1, 1, await cellOfKind(1)); await shot('06-guess'); await press(1, 0);
  s = await st(); ok(s.found === 1 && s.phase === 'reveal' && s.score === 10, 'gold pick scores 10');
  await shot('07-gold'); await adv(1.4); ok((await st()).phase === 'guess', 'gold keeps the turn');
  await goTo(1, 1, await cellOfKind(0)); await press(1, 0); await shot('08-blank'); await adv(1.4);
  s = await st(); ok(s.phase === 'clue' && s.batteries === 6, 'blank ends the turn, 1 battery');
  await press(0, 0); await goTo(1, 1, await cellOfKind(2)); await press(1, 0); await shot('09-zap'); await adv(1.4);
  s = await st(); ok(s.phase === 'clue' && s.batteries === 4, 'zap costs 2 batteries');
  await press(0, 0); await goTo(1, 1, await cellOfKind(1)); await press(1, 0); await adv(1.4); await press(1, 1);
  s = await st(); ok(s.phase === 'clue' && s.batteries === 3 && s.found === 2, 'B stops after a pick');
  // pause + save/load
  await press(1, 9); ok((await st()).scene === 'paused', 'Start pauses'); await shot('10-paused');
  await press(0, 9); ok((await st()).scene === 'playing', 'Start resumes');
  const saved = await p.evaluate(() => JSON.stringify(gameHooks.saveState()));
  await p.evaluate(() => gameHooks.restart());
  ok((await st()).batteries === 7, 'restart gives a fresh board');
  await p.evaluate(s => gameHooks.loadState(JSON.parse(s)), saved);
  s = await st(); ok(s.scene === 'paused' && s.batteries === 3 && s.found === 2, 'loadState restores, paused');
  ok(await p.evaluate(() => { try { gameHooks.loadState({ version: 99 }); return false; } catch (e) { return true; } }), 'bad save throws');
  await p.evaluate(() => gameHooks.resume());
  // win: find the remaining gold
  for (let g = 0; g < 6; g++) {
    if ((await st()).phase === 'clue') { await press(0, 5); await press(0, 5); await press(0, 0); }
    await goTo(1, 1, await cellOfKind(1)); await press(1, 0); await adv(1.4);
  }
  s = await st(); ok(s.phase === 'end' && s.wins === 1 && s.found === 8, 'all gold -> win (score ' + s.score + ')');
  await adv(1.2); await shot('11-win');
  await press(0, 0); s = await st(); ok(s.round === 2 && s.hinter === 1 && s.phase === 'handoff', 'next board swaps roles');
  await shot('12-handoff-swapped');
  // lose: burn batteries on zaps and blanks
  await press(1, 0);
  for (let t = 0; t < 9 && (await st()).phase !== 'end'; t++) {
    await press(1, 0); const z = await cellOfKind(2); await goTo(0, 0, z === undefined ? await cellOfKind(0) : z); await press(0, 0); await adv(1.4);
  }
  s = await st(); ok(s.phase === 'end' && s.losses === 1 && s.batteries === 0, 'batteries gone -> lost');
  await adv(1.2); await shot('13-lost');
  // match mode
  await p.evaluate(() => { localStorage.setItem('tvgames.scoring', 'match'); rhDebug.G.wins = 2; rhDebug.G.batteries = 3; rhDebug.G.shown = rhDebug.G.kind.map(k => k === 1); });
  await press(0, 0); await press(0, 0);
  await p.evaluate(() => { const G = rhDebug.G; G.kind.forEach((k, i) => { G.shown[i] = k === 1; }); const i = G.kind.indexOf(1); G.shown[i] = false; G.found = 7; G.cur[1] = [i % 5, Math.floor(i / 5)]; });
  s = await st();
  await press(s.hinter, 0); await press(1 - s.hinter, 0); await adv(1.4);
  s = await st(); ok(s.scene === 'over' && s.scoring === 'match', 'match mode: 3rd win ends the match'); await adv(1.2); await shot('14-match-won');
  // lost controller
  await p.evaluate(() => { window.__keep = __pads[1]; __pads[1] = null; rhDebug.advance(0.1); }); await shot('15-pad-lost');
  ok((await p.evaluate(() => rhDebug.G.lost)) === 1, 'lost controller is noticed');
  await p.evaluate(() => { __pads[1] = __keep; rhDebug.advance(0.1); }); await press(1, 0);
  ok((await p.evaluate(() => rhDebug.G.lost)) === -1, 'A on it rejoins');
  console.log('errors:', errs.filter(e => !/404|favicon/.test(e)));
  ok(errs.filter(e => !/404|favicon/.test(e)).length === 0, 'no page errors');
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
});
