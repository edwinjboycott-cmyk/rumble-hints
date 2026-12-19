# 📳 Rumble Hints

**One player hints, one player guesses - and the hinter feels the secret words through controller rumble. A two-player word game made for the living-room TV.**

![Guessing: a 5x5 board of words](screenshots/rumble-hints-guessing.png)

25 words on the board; 8 are secretly gold, 3 are zaps. The hinter says ONE word out loud that links some gold words and sets a
number; the guesser picks. Gold keeps the turn going, a blank ends it, a zap costs an extra battery. Find all the gold before
the batteries run out, then swap roles.

**The one-screen problem, solved:** the hinter's controller buzzes as their cursor moves over gold words (two hard knocks = zap),
or they hold a trigger to show the secret map while the guesser looks away.

![Secret map showing while the guesser looks away](screenshots/rumble-hints-secret-map.png)

## Quick start
- **Open `index.html` in Chrome or Edge** and connect **two controllers** (rumble needs a gamepad; keyboard players can peek instead).
- For live tuning, serve the folder: `python3 -m http.server 8000` and open http://localhost:8000. F11 for full screen on the TV.

## How to play
| | Controller | Keyboard P1 | Keyboard P2 |
|---|---|---|---|
| Join / leave (title) | A / B | Space / Q | Enter / Slash |
| Start game (both joined) | A or Start | Space or Esc | Enter or Esc |
| Move the cursor | stick or D-pad | W A S D | arrows |
| Hinter: number down / up | LB / RB | Z / C | Comma / Period |
| Hinter: feel this word again | X | F | L |
| Hinter: peek at the secret map (hold) | LT or RT | E | Right Shift |
| Hinter: hint said, guesser's turn | A | Space | Enter |
| Guesser: pick / stop | A / B | Space / Q | Enter / Slash |
| Next board | A | Space | Enter |
| Pause / resume | Start | Esc | Esc |
| Pause: new game / back to title | Y / B | R / Q | K / Slash |

- Each turn costs one battery (7 per board). The guesser gets number + 1 picks and may stop after the first.
- All gold found = board won, with a bonus per battery left. Roles swap every board; the team score keeps adding up.
- Hints are one word, said out loud. No pointing, no faces.

## How it works
Everything is in `game.js` (tuning, Web Audio sound, input, dual-rumble, rules, drawing) plus `words.js` - 345 plain everyday nouns,
not repeated until the list runs out (used words are remembered in localStorage). 1920x1080 canvas scaled to fit.

## Config
- `tuning.json` (re-read live when served): gold and zap counts, batteries, max hint number, bonus pick, rumble on/off and strength, points, colours, volume. Out-of-range values are clamped and a red bar says so.
- Add or swap words in `words.js`.
- Scoring is endless by default; for "first to N boards" run `localStorage.setItem('tvgames.scoring', 'match')` in the browser console.

## Tests (optional)
`PWCORE=<dir>/node_modules/playwright-core node test/play.js . /tmp/rumble-hints-shots` - headless muted Chrome with two fake controllers: rule checks plus screenshots.

## Ideas welcome - open an issue
Themed word packs, other languages, a timer mode - open an issue or a PR.
