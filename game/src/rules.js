// Core tactics engine: state, movement, line of sight, deterministic damage
// preview, knockback, hazards, telegraphs and scoring. Pure logic only —
// importing this module never touches the DOM, so Node can test it directly.
import { RULES, SCORE, TERRAIN } from "./config.js";
import { STAGES, terrainGrid } from "./maps.js";
import { unitDef } from "./units.js";
import { makeRng } from "./random.js";

export const key = (x, y) => `${x},${y}`;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

let nextUnitId = 1;

export function makeUnit(kind, x, y) {
  const def = unitDef(kind);
  return {
    id: nextUnitId++,
    kind,
    name: def.name,
    side: def.side,
    x,
    y,
    hp: def.hp,
    maxHp: def.hp,
    ap: RULES.apPerActivation,
    attackUsed: false,
    cooldown: 0,
    burning: 0,
    slow: 0,
    alive: true,
    facing: def.side === "player" ? { x: 1, y: 0 } : { x: -1, y: 0 },
    intent: null,
  };
}

export function createState(stageIndex = 0, seed = 1, carryHp = null) {
  const stage = STAGES[stageIndex];
  if (!stage) throw new Error(`Unknown stage ${stageIndex}`);
  const units = [];
  for (const spawn of stage.players) {
    const unit = makeUnit(spawn.kind, spawn.x, spawn.y);
    if (carryHp && carryHp[spawn.kind] != null) {
      unit.hp = clamp(carryHp[spawn.kind], 1, unit.maxHp);
    }
    units.push(unit);
  }
  for (const spawn of stage.enemies) units.push(makeUnit(spawn.kind, spawn.x, spawn.y));
  const state = {
    stageIndex,
    stage,
    terrain: terrainGrid(stage),
    units,
    turn: 1,
    order: [],
    orderIndex: 0,
    burningTiles: [],
    telegraphs: [],
    log: [`${stage.name}: ${stage.objective}`],
    hazardKills: 0,
    enemiesDefeated: 0,
    result: null, // "victory" | "defeat"
    resultReason: "",
    rng: makeRng(seed),
    seed,
    bossSummonCounter: 0,
  };
  beginRound(state, true);
  return state;
}

export function terrainAt(state, x, y) {
  if (!inBounds(state, x, y)) return TERRAIN.PILLAR;
  return state.terrain[y][x];
}

export function inBounds(state, x, y) {
  return x >= 0 && y >= 0 && x < state.stage.width && y < state.stage.height;
}

export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

export function livingUnits(state, side = null) {
  return state.units.filter((u) => u.alive && (!side || u.side === side));
}

export function currentUnit(state) {
  const id = state.order[state.orderIndex];
  return state.units.find((u) => u.id === id && u.alive) || null;
}

export function turnOrder(state) {
  return [...state.units]
    .filter((u) => u.alive)
    .sort((a, b) => {
      const da = unitDef(a.kind);
      const db = unitDef(b.kind);
      if (db.spd !== da.spd) return db.spd - da.spd;
      if (a.side !== b.side) return a.side === "player" ? -1 : 1;
      return a.id - b.id;
    })
    .map((u) => u.id);
}

export function beginRound(state, first = false) {
  if (!first) state.turn += 1;
  state.order = turnOrder(state);
  state.orderIndex = 0;
  for (const unit of state.units) {
    unit.ap = RULES.apPerActivation;
    unit.attackUsed = false;
    if (unit.cooldown > 0) unit.cooldown -= 1;
  }
  // Burning tiles tick down at round start; units standing in fire burn
  // when their own activation begins (see beginActivation).
  state.burningTiles = state.burningTiles
    .map((t) => ({ ...t, turns: t.turns - (first ? 0 : 1) }))
    .filter((t) => t.turns > 0);
  if (state.turn > state.stage.maxTurns && !state.result) {
    finishStage(state, "defeat", `The bell went silent: turn ${state.stage.maxTurns} ended with raiders standing.`);
  }
  const active = currentUnit(state);
  if (active) beginActivation(state, active);
}

export function beginActivation(state, unit) {
  const events = [];
  if (!unit.alive) return events;
  unit.ap = Math.max(unit.ap, RULES.apPerActivation);
  unit.attackUsed = false;
  const onFire =
    unit.burning > 0 ||
    state.burningTiles.some((t) => t.x === unit.x && t.y === unit.y);
  if (onFire) {
    unit.burning = Math.max(0, unit.burning - 1);
    events.push(...dealDamage(state, unit, RULES.burningDamage, "burning"));
    state.log.push(`${unit.name} burns for ${RULES.burningDamage}.`);
  }
  return events;
}

// Advance to the next living unit; wraps into a new round when exhausted.
export function endActivation(state) {
  if (state.result) return [];
  const events = [];
  // Toll Pulse slow lasts exactly one activation: it expires as the
  // slowed unit finishes acting, never permanently.
  const ending = state.units.find((u) => u.id === state.order[state.orderIndex]);
  if (ending && ending.slow > 0) ending.slow = 0;
  do {
    state.orderIndex += 1;
  } while (
    state.orderIndex < state.order.length &&
    !state.units.find((u) => u.id === state.order[state.orderIndex] && u.alive)
  );
  if (state.orderIndex >= state.order.length) {
    beginRound(state);
  } else {
    const active = currentUnit(state);
    if (active) events.push(...beginActivation(state, active));
  }
  checkEnd(state);
  return events;
}

export function effectiveMov(unit) {
  return Math.max(1, unitDef(unit.kind).mov - (unit.slow > 0 ? 1 : 0));
}

export function isWalkable(state, x, y, mover = null) {
  if (!inBounds(state, x, y)) return false;
  const t = terrainAt(state, x, y);
  if (t === TERRAIN.PILLAR || t === TERRAIN.FLOOD) return false;
  const occupant = unitAt(state, x, y);
  if (occupant && occupant !== mover) return false;
  return true;
}

// Breadth-first movement range. Returns Map key -> {x, y, cost, path}.
export function moveRange(state, unit) {
  const limit = effectiveMov(unit);
  const seen = new Map();
  const queue = [{ x: unit.x, y: unit.y, cost: 0, path: [{ x: unit.x, y: unit.y }] }];
  seen.set(key(unit.x, unit.y), queue[0]);
  while (queue.length) {
    const node = queue.shift();
    if (node.cost >= limit) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = node.x + dx;
      const ny = node.y + dy;
      const k = key(nx, ny);
      if (seen.has(k) || !isWalkable(state, nx, ny, unit)) continue;
      const next = { x: nx, y: ny, cost: node.cost + 1, path: [...node.path, { x: nx, y: ny }] };
      seen.set(k, next);
      queue.push(next);
    }
  }
  seen.delete(key(unit.x, unit.y));
  return seen;
}

export function applyMove(state, unit, x, y) {
  const range = moveRange(state, unit);
  const node = range.get(key(x, y));
  if (!node || unit.ap < 1) return { ok: false, reason: "UNREACHABLE" };
  unit.facing = {
    x: Math.sign(x - unit.x) || unit.facing.x,
    y: Math.sign(y - unit.y),
  };
  if (unit.facing.x !== 0) unit.facing.y = 0;
  unit.x = x;
  unit.y = y;
  unit.ap -= 1;
  state.log.push(`${unit.name} moves to ${x + 1},${y + 1}.`);
  return { ok: true, path: node.path };
}

// Bresenham line of sight; pillars between the endpoints block the shot.
export function lineOfSight(state, ax, ay, bx, by) {
  let x = ax;
  let y = ay;
  const dx = Math.abs(bx - ax);
  const dy = Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1;
  const sy = ay < by ? 1 : -1;
  let err = dx - dy;
  while (!(x === bx && y === by)) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (x === bx && y === by) break;
    if (terrainAt(state, x, y) === TERRAIN.PILLAR) return false;
  }
  return true;
}

export function attackRange(state, unit) {
  const def = unitDef(unit.kind);
  const bonus =
    def.ranged && terrainAt(state, unit.x, unit.y) === TERRAIN.HIGH
      ? RULES.highGroundRangeBonus
      : 0;
  return { min: def.rangeMin, max: def.rangeMax + bonus, bonus };
}

function isFrontal(attacker, target) {
  const dx = Math.sign(attacker.x - target.x);
  const dy = Math.sign(attacker.y - target.y);
  return dx === target.facing.x && dy === target.facing.y;
}

function besidePillar(state, x, y) {
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(
    ([dx, dy]) => terrainAt(state, x + dx, y + dy) === TERRAIN.PILLAR,
  );
}

// Deterministic preview: exact damage plus the reason a shot cannot land.
export function previewAttack(state, attacker, target, useSkill = false) {
  const def = unitDef(attacker.kind);
  const spec = useSkill ? def.skill : def.attack;
  const base = {
    ok: false,
    reason: "",
    notes: [],
    damage: 0,
    lethal: false,
    push: spec ? spec.push || 0 : 0,
    pushDir: null,
    floodKill: false,
    collision: false,
    spec,
  };
  if (!spec) return { ...base, reason: "NO SKILL" };
  if (!target || !target.alive) return { ...base, reason: "NO TARGET" };
  if (attacker.ap < 1) return { ...base, reason: "NO AP LEFT" };
  if (attacker.attackUsed) return { ...base, reason: "ALREADY ATTACKED" };
  if (useSkill && attacker.cooldown > 0) {
    return { ...base, reason: `SKILL READY IN ${attacker.cooldown}` };
  }
  if (def.kind === "bellringer" && useSkill) {
    if (target.side !== "player") return { ...base, reason: "ALLY ONLY" };
    if (manhattan(attacker.x, attacker.y, target.x, target.y) > spec.swapRange) {
      return { ...base, reason: "OUT OF RANGE" };
    }
    return { ...base, ok: true, notes: ["SWAP", `+${spec.bonusAp} AP`, `HEAL ${spec.heal}`] };
  }
  if (target.side === attacker.side) return { ...base, reason: "FRIENDLY FIRE OFF" };

  const dist = manhattan(attacker.x, attacker.y, target.x, target.y);
  const range = attackRange(state, attacker);
  if (def.straightLine && attacker.x !== target.x && attacker.y !== target.y) {
    return { ...base, reason: "STRAIGHT LINE ONLY" };
  }
  if (dist < range.min) return { ...base, reason: "TOO CLOSE" };
  if (dist > range.max) return { ...base, reason: "OUT OF RANGE" };
  const pierces = useSkill && spec.pierceCover;
  const arcs = def.arcsOverCover;
  if (!pierces && !arcs && !lineOfSight(state, attacker.x, attacker.y, target.x, target.y)) {
    return { ...base, reason: "BLOCKED BY PILLAR" };
  }

  let damage = spec.damage;
  const notes = [];
  const attackerHigh = terrainAt(state, attacker.x, attacker.y) === TERRAIN.HIGH;
  const targetHigh = terrainAt(state, target.x, target.y) === TERRAIN.HIGH;
  if (attackerHigh && !targetHigh) {
    damage = Math.ceil(damage * (1 + RULES.highGroundDamageBonus));
    notes.push("HIGH GROUND +25%");
  }
  if (targetHigh && !attackerHigh) {
    damage = Math.max(1, damage - RULES.highGroundDefense);
    notes.push("TARGET ABOVE -2");
  }
  if (unitDef(target.kind).frontalArmor && isFrontal(attacker, target)) {
    damage = Math.max(1, Math.floor(damage * (1 - RULES.doorwardFrontalReduction)));
    notes.push("FRONTAL ARMOR -50%");
  }
  if (pierces) notes.push("PIERCES COVER");
  if (arcs && !lineOfSight(state, attacker.x, attacker.y, target.x, target.y)) {
    notes.push("ARCS OVER COVER");
  }
  if (spec.slow) notes.push("-1 MOV");

  let floodKill = false;
  let collision = false;
  let pushDir = null;
  if (base.push > 0) {
    pushDir = {
      x: Math.sign(target.x - attacker.x),
      y: Math.sign(target.y - attacker.y),
    };
    if (Math.abs(target.x - attacker.x) >= Math.abs(target.y - attacker.y)) pushDir.y = 0;
    else pushDir.x = 0;
    let px = target.x;
    let py = target.y;
    for (let step = 0; step < base.push; step++) {
      const nx = px + pushDir.x;
      const ny = py + pushDir.y;
      if (terrainAt(state, nx, ny) === TERRAIN.FLOOD && inBounds(state, nx, ny)) {
        floodKill = !unitDef(target.kind).boss;
        if (unitDef(target.kind).boss) notes.push(`BOSS FLOOD ${RULES.bossFloodDamage}`);
        break;
      }
      if (!isWalkable(state, nx, ny, target)) {
        collision = true;
        notes.push(`COLLISION +${spec.collision || 0}`);
        break;
      }
      px = nx;
      py = ny;
    }
    if (floodKill) notes.push("PUSHED INTO FLOOD");
  }
  const lethal = floodKill || damage >= target.hp;
  if (lethal) notes.push("LETHAL");
  return {
    ...base,
    ok: true,
    damage,
    notes,
    lethal,
    pushDir,
    floodKill,
    collision,
  };
}

export function dealDamage(state, target, amount, source = "attack") {
  const events = [];
  if (!target.alive || amount <= 0) return events;
  target.hp -= amount;
  events.push({ type: "damage", unitId: target.id, x: target.x, y: target.y, amount, source });
  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    target.intent = null;
    state.telegraphs = state.telegraphs.filter((t) => t.ownerId !== target.id);
    if (target.side === "enemy") state.enemiesDefeated += 1;
    events.push({ type: "defeated", unitId: target.id, x: target.x, y: target.y, name: target.name });
    state.log.push(`${target.name} is defeated.`);
  }
  checkEnd(state);
  return events;
}

// Resolve knockback step by step: flood sweeps, walls and bodies collide.
export function resolvePush(state, attacker, target, push, collisionDamage) {
  const events = [];
  if (!target.alive || push <= 0) return events;
  let dir = {
    x: Math.sign(target.x - attacker.x),
    y: Math.sign(target.y - attacker.y),
  };
  if (Math.abs(target.x - attacker.x) >= Math.abs(target.y - attacker.y)) dir.y = 0;
  else dir.x = 0;
  for (let step = 0; step < push; step++) {
    const nx = target.x + dir.x;
    const ny = target.y + dir.y;
    if (inBounds(state, nx, ny) && terrainAt(state, nx, ny) === TERRAIN.FLOOD) {
      if (unitDef(target.kind).boss) {
        state.log.push(`The Bell-Thief braces at the flood edge and takes ${RULES.bossFloodDamage}.`);
        events.push(...dealDamage(state, target, RULES.bossFloodDamage, "flood"));
        events.push({ type: "label", x: target.x, y: target.y, text: "FLOOD -12" });
      } else {
        target.hp = 0;
        target.alive = false;
        target.x = nx;
        target.y = ny;
        target.intent = null;
        state.telegraphs = state.telegraphs.filter((t) => t.ownerId !== target.id);
        if (target.side === "enemy") {
          state.enemiesDefeated += 1;
          state.hazardKills += 1;
        }
        events.push({ type: "swept", unitId: target.id, x: nx, y: ny, name: target.name });
        events.push({ type: "label", x: nx, y: ny, text: "SWEPT AWAY" });
        state.log.push(`${target.name} is SWEPT AWAY by the flood.`);
        checkEnd(state);
      }
      return events;
    }
    if (!isWalkable(state, nx, ny, target)) {
      if (collisionDamage > 0) {
        events.push({ type: "label", x: target.x, y: target.y, text: `COLLISION +${collisionDamage}` });
        events.push(...dealDamage(state, target, collisionDamage, "collision"));
      }
      return events;
    }
    target.x = nx;
    target.y = ny;
    events.push({ type: "pushed", unitId: target.id, x: nx, y: ny });
  }
  return events;
}

export function applyAttack(state, attacker, target, useSkill = false) {
  const preview = previewAttack(state, attacker, target, useSkill);
  if (!preview.ok) return { ok: false, reason: preview.reason, events: [] };
  const def = unitDef(attacker.kind);
  const spec = preview.spec;
  attacker.ap -= 1;
  attacker.attackUsed = true;
  if (useSkill) attacker.cooldown = spec.cooldown || RULES.skillCooldown;
  attacker.facing = {
    x: Math.sign(target.x - attacker.x) || attacker.facing.x,
    y: Math.abs(target.y - attacker.y) > Math.abs(target.x - attacker.x)
      ? Math.sign(target.y - attacker.y)
      : 0,
  };
  if (attacker.facing.x !== 0 && Math.abs(target.x - attacker.x) >= Math.abs(target.y - attacker.y)) {
    attacker.facing.y = 0;
  }
  const events = [];
  if (def.kind === "bellringer" && useSkill) {
    const ax = attacker.x;
    const ay = attacker.y;
    attacker.x = target.x;
    attacker.y = target.y;
    target.x = ax;
    target.y = ay;
    target.ap = Math.min(3, target.ap + (spec.bonusAp || 1));
    target.hp = Math.min(target.maxHp, target.hp + (spec.heal || 0));
    events.push({ type: "label", x: target.x, y: target.y, text: `SWAP +${spec.bonusAp} AP` });
    state.log.push(`Bellringer swaps with ${target.name} (+${spec.bonusAp} AP, heal ${spec.heal}).`);
    return { ok: true, preview, events };
  }
  events.push({ type: "attack", fromId: attacker.id, toId: target.id, skill: useSkill });
  events.push(...dealDamage(state, target, preview.damage, spec.name));
  if (spec.slow && target.alive) target.slow = 1;
  if (preview.push > 0 && target.alive) {
    events.push(...resolvePush(state, attacker, target, preview.push, spec.collision || 0));
  }
  state.log.push(
    `${attacker.name} ${spec.name} hits ${target.name} for ${preview.damage}` +
      (preview.notes.length ? ` (${preview.notes.join(", ")})` : "") + ".",
  );
  checkEnd(state);
  return { ok: true, preview, events };
}

// Oilwright Oilfire: 3x3 area, pillar cover halves it, tiles keep burning.
export function previewArea(state, unit, cx, cy) {
  const def = unitDef(unit.kind);
  const spec = def.skill;
  const dist = manhattan(unit.x, unit.y, cx, cy);
  const range = attackRange(state, unit);
  if (unit.ap < 1) return { ok: false, reason: "NO AP LEFT", tiles: [], hits: [] };
  if (unit.attackUsed) return { ok: false, reason: "ALREADY ATTACKED", tiles: [], hits: [] };
  if (unit.cooldown > 0) return { ok: false, reason: `SKILL READY IN ${unit.cooldown}`, tiles: [], hits: [] };
  if (dist < range.min) return { ok: false, reason: "TOO CLOSE", tiles: [], hits: [] };
  if (dist > range.max) return { ok: false, reason: "OUT OF RANGE", tiles: [], hits: [] };
  const tiles = [];
  for (let y = cy - 1; y <= cy + 1; y++) {
    for (let x = cx - 1; x <= cx + 1; x++) {
      if (inBounds(state, x, y)) tiles.push({ x, y });
    }
  }
  const attackerHigh = terrainAt(state, unit.x, unit.y) === TERRAIN.HIGH;
  const hits = [];
  for (const tile of tiles) {
    const victim = unitAt(state, tile.x, tile.y);
    if (!victim || victim.side === unit.side) continue;
    let damage = spec.damage;
    const notes = [];
    if (attackerHigh && terrainAt(state, victim.x, victim.y) !== TERRAIN.HIGH) {
      damage = Math.ceil(damage * (1 + RULES.highGroundDamageBonus));
      notes.push("HIGH GROUND +25%");
    }
    if (besidePillar(state, victim.x, victim.y)) {
      damage = Math.max(1, Math.floor(damage * (1 - RULES.pillarAoeReduction)));
      notes.push("PILLAR COVER -50%");
    }
    hits.push({ unit: victim, damage, notes, lethal: damage >= victim.hp });
  }
  return { ok: true, reason: "", tiles, hits, center: { x: cx, y: cy } };
}

export function applyArea(state, unit, cx, cy) {
  const preview = previewArea(state, unit, cx, cy);
  if (!preview.ok) return { ok: false, reason: preview.reason, events: [] };
  unit.ap -= 1;
  unit.attackUsed = true;
  unit.cooldown = unitDef(unit.kind).skill.cooldown || RULES.skillCooldown;
  const events = [{ type: "area", x: cx, y: cy, tiles: preview.tiles }];
  for (const tile of preview.tiles) {
    if (terrainAt(state, tile.x, tile.y) === TERRAIN.PILLAR) continue;
    if (terrainAt(state, tile.x, tile.y) === TERRAIN.FLOOD) continue;
    const existing = state.burningTiles.find((t) => t.x === tile.x && t.y === tile.y);
    // +1 because tiles tick down at round start: this keeps the fire
    // burning through two full rounds of activations, as specified.
    if (existing) existing.turns = RULES.burningTurns + 1;
    else state.burningTiles.push({ x: tile.x, y: tile.y, turns: RULES.burningTurns + 1 });
  }
  for (const hit of preview.hits) {
    hit.unit.burning = RULES.burningTurns;
    events.push(...dealDamage(state, hit.unit, hit.damage, "Oilfire"));
  }
  state.log.push(
    `Oilwright Oilfire at ${cx + 1},${cy + 1} hits ${preview.hits.length} raider(s); tiles burn for ${RULES.burningTurns} turns.`,
  );
  checkEnd(state);
  return { ok: true, preview, events };
}

// Telegraphs: red danger zones declared one turn, executed the next.
export function telegraphTiles(state, unit, kind, center = null) {
  const tiles = [];
  const add = (x, y) => {
    if (inBounds(state, x, y)) tiles.push({ x, y });
  };
  if (kind === "sweep") {
    const fx = unit.x + unit.facing.x;
    const fy = unit.y + unit.facing.y;
    add(fx, fy);
    add(fx + Math.abs(unit.facing.y), fy + Math.abs(unit.facing.x));
    add(fx - Math.abs(unit.facing.y), fy - Math.abs(unit.facing.x));
  } else if (kind === "mortar" && center) {
    add(center.x, center.y);
    add(center.x + 1, center.y);
    add(center.x, center.y + 1);
    add(center.x + 1, center.y + 1);
  } else if (kind === "cross" && center) {
    add(center.x, center.y);
    add(center.x + 1, center.y);
    add(center.x - 1, center.y);
    add(center.x, center.y + 1);
    add(center.x, center.y - 1);
  }
  return tiles;
}

export function declareTelegraph(state, unit, kind, center, damage) {
  const tiles = telegraphTiles(state, unit, kind, center);
  const telegraph = {
    ownerId: unit.id,
    ownerName: unit.name,
    kind,
    tiles,
    damage,
    declaredTurn: state.turn,
  };
  state.telegraphs = state.telegraphs.filter((t) => t.ownerId !== unit.id);
  state.telegraphs.push(telegraph);
  unit.intent = kind;
  state.log.push(`${unit.name} telegraphs ${kind}: move out of the red zone!`);
  return telegraph;
}

export function executeTelegraph(state, telegraph) {
  const events = [{ type: "telegraph-fire", tiles: telegraph.tiles, kind: telegraph.kind }];
  for (const tile of telegraph.tiles) {
    const victim = unitAt(state, tile.x, tile.y);
    if (!victim || victim.side !== "player") continue;
    let damage = telegraph.damage;
    if (besidePillar(state, victim.x, victim.y)) {
      damage = Math.max(1, Math.floor(damage * (1 - RULES.pillarAoeReduction)));
      events.push({ type: "label", x: victim.x, y: victim.y, text: "PILLAR COVER -50%" });
    }
    events.push(...dealDamage(state, victim, damage, telegraph.kind));
  }
  state.telegraphs = state.telegraphs.filter((t) => t !== telegraph);
  const owner = state.units.find((u) => u.id === telegraph.ownerId);
  if (owner) owner.intent = null;
  state.log.push(`${telegraph.ownerName}'s ${telegraph.kind} lands.`);
  checkEnd(state);
  return events;
}

export function dangerTiles(state) {
  const set = new Set();
  for (const t of state.telegraphs) for (const tile of t.tiles) set.add(key(tile.x, tile.y));
  return set;
}

export function checkEnd(state) {
  if (state.result) return state.result;
  const players = livingUnits(state, "player");
  const enemies = livingUnits(state, "enemy");
  const boss = state.units.find((u) => unitDef(u.kind).boss);
  if (boss && !boss.alive) {
    finishStage(state, "victory", "The Bell-Thief falls. The ninth bell rings clear.");
  } else if (enemies.length === 0) {
    finishStage(state, "victory", "Every raider is defeated. The abbey holds.");
  } else if (players.length === 0) {
    finishStage(state, "defeat", "All four bell-keepers have fallen.");
  }
  return state.result;
}

export function finishStage(state, result, reason) {
  if (state.result) return;
  state.result = result;
  state.resultReason = reason;
  state.log.push(reason);
}

export function stageScore(state) {
  const turnsLeft = Math.max(0, state.stage.maxTurns - state.turn + (state.result === "victory" ? 1 : 0));
  const survivors = livingUnits(state, "player").length;
  return {
    turnsLeft,
    survivors,
    hazardKills: state.hazardKills,
    enemiesDefeated: state.enemiesDefeated,
    total:
      turnsLeft * SCORE.perTurnLeft +
      survivors * SCORE.perSurvivor +
      state.hazardKills * SCORE.perHazardKill +
      state.enemiesDefeated * SCORE.perEnemyDefeated,
  };
}

export function carryOverHp(state) {
  const carry = {};
  for (const unit of state.units) {
    if (unit.side !== "player") continue;
    carry[unit.kind] = unit.alive
      ? Math.min(unit.maxHp, unit.hp + RULES.healBetweenStages)
      : Math.ceil(unit.maxHp / 2);
  }
  return carry;
}
