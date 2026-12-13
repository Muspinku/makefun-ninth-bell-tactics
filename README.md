# 🔔 THE NINTH BELL — Turn-Based Tactics

[![make.fun bounty](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Muspinku/makefun-ninth-bell-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Muspinku/makefun-ninth-bell-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

**Four bell-keepers hold a flooded abbey grid: read every raider's intent, shove them into the flood, and ring all three stages clear.**

A deterministic, Into-the-Breach-style tactics game. There are no dice: every
attack shows its exact damage, knockback arrow, and the reason a shot is
blocked before you commit. Raiders telegraph their biggest attacks one turn
ahead in red danger zones — positioning, terrain, and push combos decide
every battle.

## How to play

- **Goal:** defeat every raider before the turn limit (stage 3: kill the
  Bell-Thief boss). You lose if all four keepers fall or time runs out.
  Score rewards turns left, surviving keepers, and flood kills. Keepers
  heal between stages.
- **Turn order:** initiative interleaves both sides by SPD — watch the bar
  on top; the active unit pulses gold.
- **Action points:** 2 AP per unit. Move = 1 AP, attack/skill = 1 AP, any
  order. Double move is allowed; one attack per activation. Skills cool
  down for 2 turns. End Turn / Wait passes.
- **Terrain:** high ground grants +25% damage, +1 ranged range, and -2
  damage taken from below. Pillars block straight-line shots and halve
  area damage for units beside them. Flood cannot be walked on — a unit
  pushed in is **SWEPT AWAY** (the boss only takes 12). Oilfire leaves
  burning tiles (2 damage/turn for 2 turns).
- **Intent:** icons over raiders show their plan. Doorward sweeps (1x3),
  Rain Mortar downpours (2x2), and the Bell-Thief's cross are telegraphed
  in red and land on that raider's next turn — step out or take cover.

### The bell-keepers

| Keeper | Role | Attack | Skill |
| --- | --- | --- | --- |
| **Mason** (HP 24) | Shove specialist | Bell Hammer 6 DMG, push 1 | Shove 5 DMG, push 2, +3 collision |
| **Sparrow** (HP 16) | Straight-line bolt, RNG 2-4 | Roof Bolt 6 DMG | Piercing Bolt 7 DMG through cover |
| **Oilwright** (HP 15) | Arcing area fire, RNG 2-3 | Ember Orb 5 DMG over cover | Oilfire 3x3, 4 DMG + burning |
| **Bellringer** (HP 17) | Tempo & rescue | Toll Pulse 4 DMG, -1 MOV | Swap Toll: swap with ally ≤3, +1 AP, heal 3 |

### The raiders

- **Scurrier** (HP 10, SPD 10) — rushes your weakest keeper.
- **Doorward** (HP 20) — -50% damage from the front; telegraphs a 1x3 sweep.
  Flank it, or push it swimming.
- **Rain Mortar** (HP 14, RNG 3-5) — telegraphs a 2x2 downpour.
- **Bell-Thief** (HP 36, boss) — telegraphs a cross and summons a Scurrier
  every 3 turns.

### Stages

1. **Flooded Nave** (8x8, 8 turns) — 2 Scurriers, 1 Doorward, 1 Rain Mortar.
2. **Bell Court** (9x9, 10 turns) — 2 Scurriers, 2 Doorwards, 1 Rain Mortar.
3. **Ninth Bell Roof** (9x9, 12 turns) — the Bell-Thief, 2 Doorwards,
   2 Scurriers.

## Controls

- **Mouse:** click a keeper to inspect, cyan tiles to move, red-bracketed
  raiders to attack. Hover anything for the exact preview.
- **Keyboard:** WASD/arrows move the grid cursor, Enter/Space confirms,
  Tab cycles keepers, 1 attack mode, 2 skill mode, 3/E end turn,
  H help, M mute, R restart stage.
- URL parameters: `?seed=123` fixes the seed; `?shot=cover|push|aoe|victory`
  opens the deterministic screenshot scenes.

## Run it

```sh
node serve.ts            # http://localhost:8080/  (--port to change)
node test-headless.mjs   # pure-logic tests + greedy-policy balance simulation
```

No dependencies, no build step, no network calls at runtime. Audio is
procedural WebAudio (lazy, mutable). All state is in memory.

## Layout

```
game/
  index.html        canvas 1280x800 + HUD
  styles.css
  src/
    config.js       constants, terrain and scoring rules
    random.js       seeded RNG
    units.js        4 keeper + 4 raider catalogue
    maps.js         3 stages (terrain + spawns)
    rules.js        engine: BFS movement, LoS, preview, knockback, telegraphs
    ai.js           raider utility AI + greedy keeper policy for tests
    audio.js        procedural WebAudio
    renderer.js     canvas board, silhouettes, overlays, floating damage
    ui.js           initiative bar, unit card, preview panel, modals
    shots.js        deterministic screenshot scenes
    main.js         state machine and input
main.ts             make.fun packager (vendor dossier)
serve.ts            static server (stdlib only)
test-headless.mjs   logic tests; imports never touch the DOM
shots.json          screenshot manifest
```

## License

MIT — see [LICENSE](LICENSE).
