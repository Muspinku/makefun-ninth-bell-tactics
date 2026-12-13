// THE NINTH BELL — entry point: state machine, input, enemy sequencing.
// Rules live in rules.js, raider brains in ai.js, drawing in renderer.js.
import { STAGES } from "./maps.js";
import { TERRAIN_INFO } from "./config.js";
import { unitDef } from "./units.js";
import {
  applyArea,
  applyAttack,
  attackRange,
  applyMove,
  carryOverHp,
  createState,
  currentUnit,
  endActivation,
  livingUnits,
  moveRange,
  previewArea,
  previewAttack,
  stageScore,
  terrainAt,
  unitAt,
} from "./rules.js";
import { enemyTurn, refreshIntents } from "./ai.js";
import { Renderer, tileAtPixel } from "./renderer.js";
import { BellAudio } from "./audio.js";
import { hideStageModal, showStageModal, toggleHelp, updateHud } from "./ui.js";
import { makeShot } from "./shots.js";

const params = new URLSearchParams(location.search);
const seed = Number(params.get("seed") || 20261213);
const shotName = params.get("shot");

const canvas = document.getElementById("board");
const renderer = new Renderer(canvas);
const audio = new BellAudio();

let state = null;
let selectedId = null;
let cursor = { x: 1, y: 1 };
let hover = null;
let skillMode = false;
let mode = "title"; // title | playing | modal
let fx = [];
let campaignScore = 0;
let busy = false;
let lastHudKey = null;

function activeUnit() {
  return state ? currentUnit(state) : null;
}

function selectedUnit() {
  return state?.units.find((u) => u.id === selectedId) || activeUnit();
}

function pushFx(events) {
  const now = performance.now();
  for (const event of events || []) {
    if (event.type === "damage") {
      fx.push({ x: event.x, y: event.y, text: `-${event.amount}`, color: "#ffd166", size: 34, born: now });
    } else if (event.type === "label") {
      fx.push({ x: event.x, y: event.y, text: event.text, color: "#a5f3fc", size: 27, born: now });
    } else if (event.type === "swept") {
      fx.push({ x: event.x, y: event.y, text: "SWEPT AWAY", color: "#a5f3fc", size: 30, born: now });
      audio.splash();
    } else if (event.type === "defeated") {
      fx.push({ x: event.x, y: event.y, text: `${event.name} DOWN`, color: "#ffb3c1", size: 26, born: now });
    } else if (event.type === "telegraph") {
      audio.telegraph();
    } else if (event.type === "attack") {
      audio.attack();
    }
  }
}

function startStage(stageIndex, carryHp = null) {
  state = createState(stageIndex, seed + stageIndex * 101, carryHp);
  refreshIntents(state);
  skillMode = false;
  fx = [];
  busy = false;
  mode = "playing";
  hideStageModal();
  document.getElementById("titleScreen").classList.remove("open");
  const active = activeUnit();
  selectedId = active?.id ?? null;
  if (active) cursor = { x: active.x, y: active.y };
  sync();
  maybeRunEnemies();
}

function restartRun() {
  campaignScore = 0;
  startStage(0);
}

function computeView() {
  const active = activeUnit();
  const selected = selectedUnit();
  const canAct =
    mode === "playing" && !busy && active && active.side === "player" &&
    selected && selected.id === active.id && !state.result;
  const moveTiles = canAct && active.ap >= 1 ? moveRange(state, active) : null;
  const attackTiles = [];
  if (canAct && active.ap >= 1 && !active.attackUsed) {
    const range = attackRange(state, active);
    for (let y = 0; y < state.stage.height; y++) {
      for (let x = 0; x < state.stage.width; x++) {
        const dist = Math.abs(x - active.x) + Math.abs(y - active.y);
        if (dist >= range.min && dist <= range.max) attackTiles.push({ x, y });
      }
    }
  }
  const attackTargetIds = new Set();
  if (canAct && active.ap >= 1 && !active.attackUsed) {
    for (const enemy of livingUnits(state, "enemy")) {
      if (active.kind === "oilwright" && skillMode) continue;
      if (previewAttack(state, active, enemy, skillMode).ok) attackTargetIds.add(enemy.id);
    }
  }
  let preview = null;
  let areaPreview = null;
  let hoverUnit = null;
  const focusTile = hover || cursor;
  if (focusTile && state) {
    hoverUnit = unitAt(state, focusTile.x, focusTile.y);
    if (canAct && active.kind === "oilwright" && skillMode) {
      areaPreview = previewArea(state, active, focusTile.x, focusTile.y);
      preview = areaPreview.ok
        ? {
            title: `Oilfire 3x3 — ${areaPreview.hits.length} raider(s) hit`,
            ok: true,
            damage: areaPreview.hits[0]?.damage ?? 4,
            notes: [
              ...new Set(areaPreview.hits.flatMap((h) => h.notes)),
              "BURNING 2 TURNS",
              ...(areaPreview.hits.some((h) => h.lethal) ? ["LETHAL"] : []),
            ],
          }
        : { title: "Oilfire", ok: false, reason: areaPreview.reason, notes: [] };
    } else if (canAct && hoverUnit && hoverUnit.id !== active.id) {
      const result = previewAttack(state, active, hoverUnit, skillMode);
      const spec = skillMode ? unitDef(active.kind).skill : unitDef(active.kind).attack;
      preview = {
        title: `${spec?.name || "Attack"} → ${hoverUnit.name} (${hoverUnit.hp} HP)`,
        ok: result.ok,
        damage: result.ok ? result.damage : null,
        notes: result.notes,
        reason: result.ok ? "" : result.reason,
        push: result.push,
        pushDir: result.pushDir,
      };
      if (!result.ok) preview = { ...preview, damage: null };
      var rawPreview = result;
    } else if (hoverUnit) {
      const def = unitDef(hoverUnit.kind);
      preview = {
        title: `${def.name} — ${def.role}`,
        ok: true,
        damage: null,
        notes: [`HP ${hoverUnit.hp}/${hoverUnit.maxHp}`, `SPD ${def.spd}`],
        reason: def.blurb,
      };
    } else {
      const info = TERRAIN_INFO[terrainAt(state, focusTile.x, focusTile.y)];
      const reachable = moveTiles?.has(`${focusTile.x},${focusTile.y}`);
      preview = {
        title: info.label,
        ok: true,
        damage: null,
        notes: reachable ? ["MOVE HERE (1 AP)"] : [],
        reason: info.note,
      };
    }
  }
  return {
    activeId: active?.id ?? null,
    selectedId: selected?.id ?? null,
    cursor,
    hover,
    hoverUnit,
    moveTiles,
    attackTiles,
    attackTargetIds,
    areaPreview,
    preview,
    rawPreview: typeof rawPreview !== "undefined" ? rawPreview : null,
    skillMode,
    campaignScore,
    fx,
    now: performance.now(),
  };
}

function sync() {
  if (!state) return;
  const view = computeView();
  // Renderer wants the raw rules preview for the knockback arrow.
  renderer.draw(state, { ...view, preview: view.rawPreview || view.preview });
  // Rebuild the DOM HUD only when something it shows actually changed;
  // the canvas still animates every frame.
  const hudKey = JSON.stringify([
    mode, busy, skillMode, campaignScore, state.turn, state.result,
    state.hazardKills, state.enemiesDefeated, view.activeId, view.selectedId,
    view.preview?.title, view.preview?.damage, view.preview?.reason,
    state.units.map((u) => [u.x, u.y, u.hp, u.ap, u.cooldown, u.alive, u.slow]),
    state.telegraphs.length, state.log.length,
  ]);
  if (hudKey !== lastHudKey) {
    lastHudKey = hudKey;
    updateHud(state, view);
  }
}

function frame() {
  fx = fx.filter((item) => item.sticky || performance.now() - item.born < (item.life || 1600));
  sync();
  requestAnimationFrame(frame);
}

function afterPlayerAction(events) {
  pushFx(events);
  skillMode = false;
  if (state.result) return finishStageUi();
  const active = activeUnit();
  if (active && active.side === "player" && active.ap <= 0) {
    advance();
  } else {
    sync();
  }
}

function finishStageUi() {
  mode = "modal";
  const isFinal = state.stageIndex >= STAGES.length - 1;
  if (state.result === "victory") audio.victory();
  else audio.defeat();
  showStageModal(state, campaignScore, isFinal);
  sync();
}

function advance() {
  if (state.result) return finishStageUi();
  pushFx(endActivation(state));
  refreshIntents(state);
  const active = activeUnit();
  if (active) {
    selectedId = active.id;
    cursor = { x: active.x, y: active.y };
  }
  skillMode = false;
  if (state.result) return finishStageUi();
  sync();
  maybeRunEnemies();
}

function maybeRunEnemies() {
  if (mode !== "playing" || state.result) return;
  const active = activeUnit();
  if (!active) return advance(); // active unit burned out at activation start
  if (active.side !== "enemy") return;
  busy = true;
  sync();
  setTimeout(() => {
    if (mode !== "playing") { busy = false; return; }
    const unit = activeUnit();
    if (unit && unit.side === "enemy") {
      pushFx(enemyTurn(state, unit));
      if (state.result) { busy = false; return finishStageUi(); }
      pushFx(endActivation(state));
      refreshIntents(state);
    }
    busy = false;
    const next = activeUnit();
    if (next) {
      selectedId = next.id;
      cursor = { x: next.x, y: next.y };
    }
    if (state.result) return finishStageUi();
    sync();
    maybeRunEnemies();
  }, 720);
}

function handleTile(tile) {
  if (mode !== "playing" || busy || !tile || state.result) return;
  audio.ensure();
  cursor = tile;
  const active = activeUnit();
  if (!active || active.side !== "player") return;
  const clicked = unitAt(state, tile.x, tile.y);

  // Inspecting another keeper (or a raider) never spends AP.
  if (clicked && clicked.side === "player" && clicked.id !== active.id &&
      !(skillMode && active.kind === "bellringer")) {
    selectedId = clicked.id;
    audio.select();
    return sync();
  }
  if (selectedId !== active.id) {
    selectedId = active.id;
    if (clicked?.id !== active.id) return sync();
  }

  if (skillMode && active.kind === "oilwright") {
    const result = applyArea(state, active, tile.x, tile.y);
    if (result.ok) {
      audio.skill();
      return afterPlayerAction(result.events);
    }
    return sync();
  }
  if (clicked && clicked.id !== active.id) {
    const result = applyAttack(state, active, clicked, skillMode);
    if (result.ok) {
      if (skillMode) audio.skill();
      return afterPlayerAction(result.events);
    }
    return sync();
  }
  if (!clicked && active.ap >= 1) {
    const result = applyMove(state, active, tile.x, tile.y);
    if (result.ok) {
      audio.move();
      pushFx([{ type: "label", x: tile.x, y: tile.y, text: "MOVE" }]);
      if (active.ap <= 0) return advance();
      return sync();
    }
  }
  sync();
}

canvas.addEventListener("mousemove", (event) => {
  const rect = canvas.getBoundingClientRect();
  const px = ((event.clientX - rect.left) / rect.width) * canvas.width;
  const py = ((event.clientY - rect.top) / rect.height) * canvas.height;
  hover = state ? tileAtPixel(state, px, py) : null;
});
canvas.addEventListener("mouseleave", () => { hover = null; });
canvas.addEventListener("click", (event) => {
  const rect = canvas.getBoundingClientRect();
  const px = ((event.clientX - rect.left) / rect.width) * canvas.width;
  const py = ((event.clientY - rect.top) / rect.height) * canvas.height;
  handleTile(state ? tileAtPixel(state, px, py) : null);
});

document.getElementById("startBtn").addEventListener("click", () => {
  audio.ensure();
  audio.bell();
  restartRun();
});
document.getElementById("attackBtn").addEventListener("click", () => {
  skillMode = false;
  audio.select();
  sync();
});
document.getElementById("skillBtn").addEventListener("click", () => {
  skillMode = !skillMode;
  audio.select();
  sync();
});
document.getElementById("endBtn").addEventListener("click", () => {
  if (mode === "playing" && !busy && activeUnit()?.side === "player") advance();
});
document.getElementById("helpBtn").addEventListener("click", () => toggleHelp());
document.getElementById("closeHelpBtn").addEventListener("click", () => toggleHelp(false));
document.getElementById("muteBtn").addEventListener("click", (event) => {
  const muted = audio.toggleMute();
  event.currentTarget.textContent = muted ? "🔇 Muted [M]" : "🔊 Sound [M]";
});
document.getElementById("restartBtn").addEventListener("click", () => {
  if (state) startStage(state.stageIndex);
});
document.getElementById("nextStageBtn").addEventListener("click", () => {
  campaignScore += stageScore(state).total;
  startStage(state.stageIndex + 1, carryOverHp(state));
});
document.getElementById("restartStageBtn").addEventListener("click", () => {
  startStage(state.stageIndex);
});
document.getElementById("restartRunBtn").addEventListener("click", restartRun);

window.addEventListener("keydown", (event) => {
  const k = event.key.toLowerCase();
  if (k === "h") return toggleHelp();
  if (k === "m") return document.getElementById("muteBtn").click();
  if (mode === "title" && (k === "enter" || k === " ")) {
    event.preventDefault();
    return document.getElementById("startBtn").click();
  }
  if (mode !== "playing" || !state) return;
  const moves = {
    arrowup: [0, -1], w: [0, -1],
    arrowdown: [0, 1], s: [0, 1],
    arrowleft: [-1, 0], a: [-1, 0],
    arrowright: [1, 0], d: [1, 0],
  };
  if (moves[k]) {
    event.preventDefault();
    cursor = {
      x: Math.max(0, Math.min(state.stage.width - 1, cursor.x + moves[k][0])),
      y: Math.max(0, Math.min(state.stage.height - 1, cursor.y + moves[k][1])),
    };
    hover = cursor;
    return sync();
  }
  if (k === "enter" || k === " ") {
    event.preventDefault();
    return handleTile(cursor);
  }
  if (k === "tab") {
    event.preventDefault();
    const keepers = livingUnits(state, "player");
    const index = keepers.findIndex((u) => u.id === selectedId);
    const next = keepers[(index + 1) % keepers.length];
    if (next) {
      selectedId = next.id;
      cursor = { x: next.x, y: next.y };
      hover = cursor;
    }
    return sync();
  }
  if (k === "1") { skillMode = false; return sync(); }
  if (k === "2") { skillMode = !skillMode; return sync(); }
  if (k === "3" || k === "e") {
    if (!busy && activeUnit()?.side === "player") advance();
    return;
  }
  if (k === "r") startStage(state.stageIndex);
});

// Boot: title over a live board, or a deterministic screenshot scene.
if (shotName) {
  const shot = makeShot(shotName);
  state = shot.state;
  selectedId = shot.selectedId;
  cursor = shot.cursor;
  hover = shot.hover;
  skillMode = shot.skillMode;
  fx = shot.fx.map((item) => ({ ...item, born: performance.now() }));
  mode = shot.showModal ? "modal" : "playing";
  if (shot.showModal) showStageModal(state, 0, false);
  sync();
} else {
  state = createState(0, seed);
  refreshIntents(state);
  selectedId = activeUnit()?.id ?? null;
  mode = "title";
  document.getElementById("titleScreen").classList.add("open");
  sync();
}
requestAnimationFrame(frame);
