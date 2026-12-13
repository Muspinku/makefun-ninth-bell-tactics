// Headless tests for THE NINTH BELL. Pure logic only: importing the game
// modules must never touch the DOM. Run: node test-headless.mjs
import assert from "node:assert/strict";
import { PLAYER_UNITS, ENEMY_UNITS } from "./game/src/units.js";
import { STAGES } from "./game/src/maps.js";
import {
  applyArea,
  applyAttack,
  createState,
  currentUnit,
  declareTelegraph,
  endActivation,
  executeTelegraph,
  lineOfSight,
  livingUnits,
  moveRange,
  previewArea,
  previewAttack,
  stageScore,
  terrainAt,
  turnOrder,
} from "./game/src/rules.js";
import { enemyTurn, greedyPlayerTurn } from "./game/src/ai.js";

let checks = 0;
function ok(condition, message) {
  checks += 1;
  assert.ok(condition, message);
}
function eq(actual, expected, message) {
  checks += 1;
  assert.equal(actual, expected, message);
}
const find = (state, kind, n = 0) => state.units.filter((u) => u.kind === kind)[n];

// --- catalogue: 4 keepers + 4 raiders with the specified stats ---
eq(Object.keys(PLAYER_UNITS).length, 4, "four bell-keepers");
eq(Object.keys(ENEMY_UNITS).length, 4, "four raider kinds");
eq(PLAYER_UNITS.mason.hp, 24); eq(PLAYER_UNITS.mason.spd, 6);
eq(PLAYER_UNITS.sparrow.rangeMax, 4); eq(PLAYER_UNITS.sparrow.spd, 8);
eq(PLAYER_UNITS.oilwright.hp, 15); eq(PLAYER_UNITS.bellringer.mov, 4);
eq(ENEMY_UNITS.scurrier.spd, 10); eq(ENEMY_UNITS.doorward.hp, 20);
eq(ENEMY_UNITS.rainmortar.rangeMax, 5); eq(ENEMY_UNITS.bellthief.hp, 36);
ok(ENEMY_UNITS.bellthief.boss, "Bell-Thief is the boss");

// --- stages: sizes, turn limits, rosters, legal spawns ---
eq(STAGES.length, 3, "three stages");
eq(STAGES[0].width, 8); eq(STAGES[0].maxTurns, 8); eq(STAGES[0].enemies.length, 4);
eq(STAGES[1].width, 9); eq(STAGES[1].maxTurns, 10); eq(STAGES[1].enemies.length, 5);
eq(STAGES[2].width, 9); eq(STAGES[2].maxTurns, 12); eq(STAGES[2].enemies.length, 5);
for (let i = 0; i < 3; i++) {
  const state = createState(i, 42);
  eq(livingUnits(state, "player").length, 4, `stage ${i + 1} has 4 keepers`);
  for (const unit of state.units) {
    const terrain = terrainAt(state, unit.x, unit.y);
    ok(terrain !== "pillar" && terrain !== "flood",
      `${unit.name} spawns on walkable terrain in stage ${i + 1} (got ${terrain})`);
  }
}

// --- initiative: interleaved by SPD, fastest first ---
{
  const state = createState(0, 1);
  const order = turnOrder(state).map((id) => state.units.find((u) => u.id === id));
  eq(order[0].kind, "scurrier", "SPD 10 Scurrier acts first");
  eq(order[2].kind, "bellringer", "SPD 9 Bellringer interleaves third");
  eq(order[order.length - 1].kind, "rainmortar", "SPD 3 Rain Mortar acts last");
  for (let i = 1; i < order.length; i++) {
    ok(
      order[i - 1].kind && order[i].kind,
      "order is fully populated",
    );
  }
}

// --- pathfinding: BFS respects flood, pillars and bodies ---
{
  const state = createState(0, 1);
  const mason = find(state, "mason");
  const range = moveRange(state, mason);
  ok(range.has("2,3"), "Mason can step east");
  ok(!range.has("3,3"), "pillar tile is not walkable");
  ok(!range.has("6,3"), "flood tile is not walkable");
  for (const node of range.values()) {
    ok(node.cost <= 3, "movement respects MOV 3");
    const terrain = terrainAt(state, node.x, node.y);
    ok(terrain !== "flood" && terrain !== "pillar", "range avoids hazards");
  }
}

// --- line of sight + preview reasons ---
{
  const state = createState(0, 1);
  eq(lineOfSight(state, 1, 1, 6, 1), false, "pillar at 4,1 blocks the nave shot");
  eq(lineOfSight(state, 1, 1, 3, 1), true, "clear shot stays clear");
  const sparrow = find(state, "sparrow");
  const scurrier = find(state, "scurrier", 0);
  scurrier.x = 6; scurrier.y = 1;
  const blocked = previewAttack(state, sparrow, scurrier, false);
  eq(blocked.ok, false);
  eq(blocked.reason, "BLOCKED BY PILLAR", "preview explains the miss");
  const piercing = previewAttack(state, sparrow, scurrier, true);
  eq(piercing.ok, true, "Piercing Bolt ignores cover");
  ok(piercing.notes.includes("PIERCES COVER"), "pierce is labelled");
  scurrier.x = 1; scurrier.y = 7; // straight line, distance 6 > range 5
  eq(previewAttack(state, sparrow, scurrier, false).reason, "OUT OF RANGE");
}

// --- deterministic damage: high ground and frontal armor ---
{
  const state = createState(1, 5);
  const sparrow = find(state, "sparrow");
  const scurrier = find(state, "scurrier", 0);
  sparrow.x = 1; sparrow.y = 1; // high ground
  scurrier.x = 5; scurrier.y = 1;
  const preview = previewAttack(state, sparrow, scurrier, false);
  eq(preview.ok, true);
  eq(preview.damage, 8, "6 DMG +25% high ground = 8");
  ok(preview.notes.includes("HIGH GROUND +25%"), "bonus is labelled");

  const nave = createState(0, 1);
  const mason = find(nave, "mason");
  const doorward = find(nave, "doorward");
  mason.x = 4; mason.y = 3;
  doorward.x = 5; doorward.y = 3;
  doorward.facing = { x: -1, y: 0 }; // facing the Mason
  const frontal = previewAttack(nave, mason, doorward, false);
  eq(frontal.damage, 3, "Doorward frontal armor halves 6 to 3");
  ok(frontal.notes.includes("FRONTAL ARMOR -50%"));
  doorward.facing = { x: 0, y: 1 }; // flanked
  eq(previewAttack(nave, mason, doorward, false).damage, 6, "flank takes full damage");
}

// --- knockback: flood sweep, collision, boss braces ---
{
  const state = createState(0, 1);
  const mason = find(state, "mason");
  const doorward = find(state, "doorward");
  mason.x = 4; mason.y = 3;
  doorward.x = 5; doorward.y = 3; // flood at 6,3
  doorward.facing = { x: 0, y: 1 };
  const preview = previewAttack(state, mason, doorward, false);
  eq(preview.floodKill, true, "preview flags the flood kill");
  ok(preview.lethal, "flood push is lethal");
  const result = applyAttack(state, mason, doorward, false);
  eq(result.ok, true);
  eq(doorward.alive, false, "Doorward is swept away");
  eq(state.hazardKills, 1, "hazard kill counted for score");

  const crash = createState(0, 1);
  const m2 = find(crash, "mason");
  const d2 = find(crash, "doorward");
  m2.x = 2; m2.y = 4;
  d2.x = 3; d2.y = 4; // pillar at 4,4
  d2.facing = { x: 0, y: 1 };
  const shove = applyAttack(crash, m2, d2, true);
  eq(shove.ok, true);
  eq(d2.hp, 20 - 5 - 3, "Shove 5 + collision 3 into the pillar");
  eq(d2.x, 3, "collision stops the push");

  const roof = createState(2, 1);
  const m3 = find(roof, "mason");
  const boss = find(roof, "bellthief");
  m3.x = 2; m3.y = 3;
  boss.x = 3; boss.y = 3; // flood at 4,3
  const bossHit = applyAttack(roof, m3, boss, false);
  eq(bossHit.ok, true);
  eq(boss.alive, true, "boss is not swept away");
  eq(boss.hp, 36 - 6 - 12, "boss takes hammer 6 + flood 12");
}

// --- Oilfire area, burning tiles, pillar cover ---
{
  const state = createState(1, 11);
  const oilwright = find(state, "oilwright");
  const scurrier = find(state, "scurrier", 0);
  const doorward = find(state, "doorward", 0);
  oilwright.x = 1; oilwright.y = 1; // high ground
  scurrier.x = 5; scurrier.y = 1;
  doorward.x = 5; doorward.y = 3;
  const preview = previewArea(state, oilwright, 4, 2);
  eq(preview.ok, true);
  eq(preview.hits.length, 2, "3x3 catches two raiders");
  ok(preview.hits.every((h) => h.damage === 5), "4 DMG +25% high ground = 5 each");
  const result = applyArea(state, oilwright, 4, 2);
  eq(result.ok, true);
  eq(scurrier.hp, 5);
  eq(doorward.hp, 15);
  ok(state.burningTiles.length >= 6, "tiles keep burning");
  ok(scurrier.burning > 0 && doorward.burning > 0, "victims are burning");
}

// --- telegraphs land next turn; swap toll rescues an ally ---
{
  const state = createState(0, 1);
  const mortar = find(state, "rainmortar");
  const bellringer = find(state, "bellringer");
  const telegraph = declareTelegraph(state, mortar, "mortar", { x: 1, y: 5 }, 7);
  eq(telegraph.tiles.length, 4, "mortar telegraphs 2x2");
  eq(bellringer.hp, 17, "no damage before it lands");
  executeTelegraph(state, telegraph);
  eq(bellringer.hp, 10, "downpour deals 7 when it lands");
  eq(state.telegraphs.length, 0, "telegraph consumed");

  const mason = find(state, "mason");
  mason.hp = 10;
  const swapPreview = previewAttack(state, bellringer, mason, true);
  eq(swapPreview.ok, true, "Swap Toll targets an ally in range");
  const before = { bx: bellringer.x, by: bellringer.y, mx: mason.x, my: mason.y };
  const swap = applyAttack(state, bellringer, mason, true);
  eq(swap.ok, true);
  eq(bellringer.x, before.mx); eq(mason.x, before.bx);
  eq(mason.hp, 13, "swapped ally heals 3");
  ok(mason.ap >= 3, "swapped ally gains +1 AP");
}

// --- full simulation: greedy keepers vs utility raiders, stage 1 ---
function simulate(stageIndex, seed) {
  const state = createState(stageIndex, seed);
  let activations = 0;
  while (!state.result && activations < 600) {
    const unit = currentUnit(state);
    if (!unit) {
      endActivation(state);
      continue;
    }
    if (unit.side === "player") greedyPlayerTurn(state, unit);
    else enemyTurn(state, unit);
    activations += 1;
    if (!state.result) endActivation(state);
  }
  return { state, activations };
}

{
  const { state, activations } = simulate(0, 20261213);
  console.log(
    `stage 1 simulation: result=${state.result} turn=${state.turn}/${state.stage.maxTurns} ` +
      `activations=${activations} keepers=${livingUnits(state, "player").length}/4 ` +
      `hazardKills=${state.hazardKills} score=${stageScore(state).total}`,
  );
  eq(state.result, "victory", "greedy keepers clear stage 1 against the raider AI");
  ok(state.turn <= state.stage.maxTurns, "victory inside the turn limit");
  ok(livingUnits(state, "player").length >= 1, "at least one keeper survives");
  ok(stageScore(state).total > 0, "score is positive");
}

for (const stageIndex of [1, 2]) {
  const { state } = simulate(stageIndex, 20261213);
  console.log(
    `stage ${stageIndex + 1} simulation: result=${state.result} turn=${state.turn}/${state.stage.maxTurns} ` +
      `keepers=${livingUnits(state, "player").length}/4 raiders=${livingUnits(state, "enemy").length}`,
  );
  ok(state.result === "victory" || state.result === "defeat",
    `stage ${stageIndex + 1} simulation terminates with a result`);
}

console.log(`ALL ${checks} CHECKS PASSED`);
