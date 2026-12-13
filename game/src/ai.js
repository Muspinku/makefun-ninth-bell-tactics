// Utility AI for raiders, plus the greedy bell-keeper policy used by the
// headless balance test. Pure logic, no DOM access.
import { TERRAIN } from "./config.js";
import { unitDef } from "./units.js";
import {
  applyArea,
  applyAttack,
  applyMove,
  dangerTiles,
  declareTelegraph,
  executeTelegraph,
  isWalkable,
  key,
  livingUnits,
  makeUnit,
  manhattan,
  moveRange,
  previewArea,
  previewAttack,
  telegraphTiles,
  terrainAt,
} from "./rules.js";

export function refreshIntents(state) {
  for (const unit of livingUnits(state, "enemy")) {
    const pending = state.telegraphs.find((t) => t.ownerId === unit.id);
    if (pending) {
      unit.intent = pending.kind;
    } else if (unitDef(unit.kind).skill?.telegraph && unit.cooldown <= 0) {
      unit.intent = unitDef(unit.kind).skill.telegraph;
    } else if (unit.kind === "scurrier") {
      unit.intent = "rush";
    } else {
      unit.intent = "attack";
    }
  }
}

function tileSafety(state, unit, x, y) {
  let score = 0;
  if (terrainAt(state, x, y) === TERRAIN.HIGH) score += 4;
  if (dangerTiles(state).has(key(x, y))) score -= 16;
  // Standing beside flood is an invitation to the Mason.
  const nearFlood = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(
    ([dx, dy]) => terrainAt(state, x + dx, y + dy) === TERRAIN.FLOOD,
  );
  if (nearFlood) {
    const masonNear = livingUnits(state, unit.side === "enemy" ? "player" : "enemy").some(
      (u) => (u.kind === "mason" || u.kind === "doorward") && manhattan(u.x, u.y, x, y) <= 3,
    );
    score -= masonNear ? 7 : 2;
  }
  if (state.burningTiles.some((t) => t.x === x && t.y === y)) score -= 6;
  return score;
}

function reachableTiles(state, unit) {
  const tiles = [{ x: unit.x, y: unit.y, cost: 0 }];
  for (const node of moveRange(state, unit).values()) tiles.push(node);
  return tiles;
}

// Evaluate attack plans from every reachable tile without mutating the
// unit permanently: position/AP are restored before returning.
function bestAttackPlan(state, unit, targets, allowSkill) {
  const saved = { x: unit.x, y: unit.y, ap: unit.ap, attackUsed: unit.attackUsed };
  let best = null;
  for (const tile of reachableTiles(state, unit)) {
    const apNeeded = (tile.cost > 0 ? 1 : 0) + 1;
    if (apNeeded > saved.ap) continue;
    unit.x = tile.x;
    unit.y = tile.y;
    unit.ap = 2;
    unit.attackUsed = false;
    const safety = tileSafety(state, unit, tile.x, tile.y);
    for (const target of targets) {
      for (const useSkill of allowSkill ? [false, true] : [false]) {
        if (useSkill && !unitDef(unit.kind).skill) continue;
        if (useSkill && unitDef(unit.kind).skill.telegraph) continue;
        if (useSkill && unit.kind === "oilwright") continue; // area handled below
        if (useSkill && unit.kind === "bellringer") continue; // swap handled by humans
        const preview = previewAttack(state, unit, target, useSkill);
        if (!preview.ok) continue;
        let score = preview.damage * 3 + safety;
        if (preview.lethal) score += 40;
        if (preview.floodKill) score += 80;
        if (preview.collision) score += 8;
        if (unit.kind === "scurrier") score += (target.maxHp - target.hp) * 1.5;
        if (useSkill && unit.kind === "mason" && !preview.floodKill && !preview.collision && !preview.lethal) {
          score -= 12; // save Shove for a flood or a wall
        }
        if (useSkill && unit.kind === "sparrow" && !preview.lethal &&
            previewAttack(state, unit, target, false).ok) {
          score -= 10; // save Piercing Bolt for cover or a kill
        }
        if (!best || score > best.score) {
          best = { tile, target, useSkill, preview, score, area: null };
        }
      }
    }
    if (allowSkill && unit.kind === "oilwright" && unit.cooldown <= 0) {
      for (const target of targets) {
        for (const [ox, oy] of [[0, 0], [-1, 0], [0, -1], [-1, -1], [1, 0], [0, 1]]) {
          const cx = target.x + ox;
          const cy = target.y + oy;
          const preview = previewArea(state, unit, cx, cy);
          if (!preview.ok || preview.hits.length === 0) continue;
          let score = safety;
          for (const hit of preview.hits) {
            score += hit.damage * 3 + (hit.lethal ? 40 : 0) + 4; // burning value
          }
          if (preview.hits.length < 2 && !preview.hits.some((h) => h.lethal)) score -= 14;
          if (!best || score > best.score) {
            best = { tile, target, useSkill: true, preview, score, area: { x: cx, y: cy } };
          }
        }
      }
    }
  }
  unit.x = saved.x;
  unit.y = saved.y;
  unit.ap = saved.ap;
  unit.attackUsed = saved.attackUsed;
  return best;
}

function moveToward(state, unit, goal) {
  if (unit.ap < 1 || !goal) return [];
  let best = null;
  for (const tile of reachableTiles(state, unit)) {
    if (tile.cost === 0) continue;
    const dist = manhattan(tile.x, tile.y, goal.x, goal.y);
    const score = -dist * 4 + tileSafety(state, unit, tile.x, tile.y);
    if (!best || score > best.score) best = { tile, score };
  }
  if (!best) return [];
  const result = applyMove(state, unit, best.tile.x, best.tile.y);
  return result.ok ? [{ type: "move", unitId: unit.id, x: best.tile.x, y: best.tile.y }] : [];
}

function executePlan(state, unit, plan) {
  const events = [];
  if (!plan) return events;
  if (plan.tile.cost > 0) {
    const moved = applyMove(state, unit, plan.tile.x, plan.tile.y);
    if (!moved.ok) return events;
    events.push({ type: "move", unitId: unit.id, x: plan.tile.x, y: plan.tile.y });
  }
  if (plan.area) {
    const result = applyArea(state, unit, plan.area.x, plan.area.y);
    events.push(...result.events);
  } else if (plan.target && plan.target.alive) {
    const result = applyAttack(state, unit, plan.target, plan.useSkill);
    events.push(...result.events);
  }
  return events;
}

function maybeDeclareTelegraph(state, unit) {
  const def = unitDef(unit.kind);
  const skill = def.skill;
  if (!skill?.telegraph || unit.cooldown > 0 || unit.ap < 1 || unit.attackUsed) return null;
  const players = livingUnits(state, "player");
  if (skill.telegraph === "mortar") {
    let best = null;
    for (let cy = 0; cy < state.stage.height - 1; cy++) {
      for (let cx = 0; cx < state.stage.width - 1; cx++) {
        const dist = manhattan(unit.x, unit.y, cx, cy);
        if (dist < def.rangeMin || dist > def.rangeMax + 1) continue;
        const tiles = telegraphTiles(state, unit, "mortar", { x: cx, y: cy });
        const hits = players.filter((p) => tiles.some((t) => t.x === p.x && t.y === p.y));
        if (!hits.length) continue;
        const score = hits.length * 10 + hits.reduce((sum, p) => sum + (p.maxHp - p.hp), 0);
        if (!best || score > best.score) best = { cx, cy, hits, score };
      }
    }
    if (best && best.hits.length >= 1) {
      unit.ap -= 1;
      unit.attackUsed = true;
      unit.cooldown = skill.cooldown;
      declareTelegraph(state, unit, "mortar", { x: best.cx, y: best.cy }, skill.damage);
      return [{ type: "telegraph", unitId: unit.id, kind: "mortar" }];
    }
  }
  if (skill.telegraph === "sweep") {
    const nearest = [...players].sort(
      (a, b) => manhattan(unit.x, unit.y, a.x, a.y) - manhattan(unit.x, unit.y, b.x, b.y),
    )[0];
    if (nearest) {
      unit.facing = {
        x: Math.abs(nearest.x - unit.x) >= Math.abs(nearest.y - unit.y)
          ? Math.sign(nearest.x - unit.x) || -1
          : 0,
        y: Math.abs(nearest.x - unit.x) >= Math.abs(nearest.y - unit.y)
          ? 0
          : Math.sign(nearest.y - unit.y),
      };
    }
    const tiles = telegraphTiles(state, unit, "sweep");
    const hits = players.filter((p) => tiles.some((t) => t.x === p.x && t.y === p.y));
    if (hits.length >= 1) {
      unit.ap -= 1;
      unit.attackUsed = true;
      unit.cooldown = skill.cooldown;
      declareTelegraph(state, unit, "sweep", null, skill.damage);
      return [{ type: "telegraph", unitId: unit.id, kind: "sweep" }];
    }
  }
  if (skill.telegraph === "cross") {
    let best = null;
    for (const player of players) {
      if (manhattan(unit.x, unit.y, player.x, player.y) > def.rangeMax + 1) continue;
      const tiles = telegraphTiles(state, unit, "cross", { x: player.x, y: player.y });
      const hits = players.filter((p) => tiles.some((t) => t.x === p.x && t.y === p.y));
      if (!best || hits.length > best.hits.length) best = { player, hits };
    }
    if (best && best.hits.length >= 1) {
      unit.ap -= 1;
      unit.attackUsed = true;
      unit.cooldown = skill.cooldown;
      declareTelegraph(state, unit, "cross", { x: best.player.x, y: best.player.y }, skill.damage);
      return [{ type: "telegraph", unitId: unit.id, kind: "cross" }];
    }
  }
  return null;
}

function maybeSummon(state, unit) {
  if (!unitDef(unit.kind).boss) return [];
  if (state.turn % 3 !== 0 || state.lastSummonTurn === state.turn) return [];
  const spots = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]];
  for (const [dx, dy] of spots) {
    const x = unit.x + dx;
    const y = unit.y + dy;
    if (!isWalkable(state, x, y)) continue;
    const scurrier = makeUnit("scurrier", x, y);
    state.units.push(scurrier);
    state.lastSummonTurn = state.turn;
    state.log.push("The Bell-Thief tolls and a Scurrier scrambles in!");
    return [{ type: "summon", unitId: scurrier.id, x, y }];
  }
  return [];
}

// One full raider activation: resolve telegraph, maybe declare a new one,
// otherwise the best utility move+attack, then step out of danger.
export function enemyTurn(state, unit) {
  const events = [];
  if (!unit.alive || state.result) return events;
  events.push(...maybeSummon(state, unit));

  const pending = state.telegraphs.find((t) => t.ownerId === unit.id);
  if (pending && unit.ap >= 1) {
    unit.ap -= 1;
    unit.attackUsed = true;
    events.push(...executeTelegraph(state, pending));
  }

  if (!state.result && unit.ap >= 1 && !unit.attackUsed) {
    const declared = maybeDeclareTelegraph(state, unit);
    if (declared) events.push(...declared);
  }

  if (!state.result && unit.ap >= 1 && !unit.attackUsed) {
    const plan = bestAttackPlan(state, unit, livingUnits(state, "player"), false);
    if (plan && plan.score > -20) {
      events.push(...executePlan(state, unit, plan));
    }
  }

  if (!state.result && unit.ap >= 1) {
    const players = livingUnits(state, "player");
    const goal =
      unit.kind === "scurrier"
        ? [...players].sort((a, b) => a.hp - b.hp)[0]
        : [...players].sort(
            (a, b) => manhattan(unit.x, unit.y, a.x, a.y) - manhattan(unit.x, unit.y, b.x, b.y),
          )[0];
    const inDanger = dangerTiles(state).has(key(unit.x, unit.y));
    const alreadyAdjacent = goal && manhattan(unit.x, unit.y, goal.x, goal.y) <= unitDef(unit.kind).rangeMax;
    if (inDanger || !alreadyAdjacent) events.push(...moveToward(state, unit, goal));
  }
  refreshIntents(state);
  return events;
}

// Greedy bell-keeper policy for the headless balance simulation: flood
// pushes first, then the best damage/kill plan, then close the distance.
export function greedyPlayerTurn(state, unit) {
  const events = [];
  if (!unit.alive || state.result) return events;
  const enemies = livingUnits(state, "enemy");
  const plan = bestAttackPlan(state, unit, enemies, true);
  if (plan && plan.score > 0) {
    events.push(...executePlan(state, unit, plan));
  }
  if (!state.result && unit.ap >= 1 && !unit.attackUsed) {
    const goal = [...livingUnits(state, "enemy")].sort(
      (a, b) => manhattan(unit.x, unit.y, a.x, a.y) - manhattan(unit.x, unit.y, b.x, b.y),
    )[0];
    events.push(...moveToward(state, unit, goal));
    const followUp = bestAttackPlan(state, unit, livingUnits(state, "enemy"), true);
    if (followUp && followUp.tile.cost === 0 && followUp.score > 0) {
      events.push(...executePlan(state, unit, followUp));
    }
  } else if (!state.result && unit.ap >= 1 && dangerTiles(state).has(key(unit.x, unit.y))) {
    const safe = reachableTiles(state, unit)
      .filter((t) => t.cost > 0 && !dangerTiles(state).has(key(t.x, t.y)))
      .sort((a, b) => tileSafety(state, unit, b.x, b.y) - tileSafety(state, unit, a.x, a.y))[0];
    if (safe) {
      const moved = applyMove(state, unit, safe.x, safe.y);
      if (moved.ok) events.push({ type: "move", unitId: unit.id, x: safe.x, y: safe.y });
    }
  }
  return events;
}
