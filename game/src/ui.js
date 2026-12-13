// DOM HUD: initiative bar, objective, unit card, exact preview panel,
// battle log and end-of-stage modal. Presentation only.
import { TERRAIN_INFO } from "./config.js";
import { unitDef } from "./units.js";
import { livingUnits, stageScore, terrainAt } from "./rules.js";

const $ = (id) => document.getElementById(id);

export function updateHud(state, view = {}) {
  const active = state.units.find((u) => u.id === view.activeId) || null;
  const selected = state.units.find((u) => u.id === view.selectedId) || active;
  const enemiesAlive = livingUnits(state, "enemy").length;
  const enemiesTotal = enemiesAlive + state.enemiesDefeated;

  $("stageName").textContent = state.stage.name;
  $("turnLabel").textContent = `TURN ${Math.min(state.turn, state.stage.maxTurns)}/${state.stage.maxTurns}`;
  $("objective").textContent =
    `${state.stage.objective}  ·  ENEMIES ${enemiesAlive}/${enemiesTotal}` +
    (state.hazardKills ? `  ·  FLOOD KILLS ${state.hazardKills}` : "");
  $("scoreLabel").textContent = `SCORE ${stageScore(state).total + (view.campaignScore || 0)}`;

  // Initiative bar: every unit in SPD order, active keeper pulsing gold.
  const ordered = [...state.units].sort((a, b) => {
    const bySpd = unitDef(b.kind).spd - unitDef(a.kind).spd;
    if (bySpd) return bySpd;
    if (a.side !== b.side) return a.side === "player" ? -1 : 1;
    return a.id - b.id;
  });
  $("turnOrder").innerHTML = ordered
    .map((unit) => {
      const def = unitDef(unit.kind);
      const classes = [
        "chip",
        unit.side,
        unit.id === view.activeId ? "active" : "",
        unit.alive ? "" : "dead",
      ].join(" ");
      return `<div class="${classes}" title="${def.name} · SPD ${def.spd}">
        <span class="chip-glyph" style="background:${def.color}">${def.glyph}</span>
        <span class="chip-name">${def.name}</span>
        <span class="chip-hp">${unit.alive ? `${unit.hp} HP` : "DOWN"}</span>
      </div>`;
    })
    .join("");

  if (selected) {
    const def = unitDef(selected.kind);
    const terrain = TERRAIN_INFO[terrainAt(state, selected.x, selected.y)];
    const apPips = "●".repeat(Math.max(0, selected.ap)) + "○".repeat(Math.max(0, 2 - selected.ap));
    $("unitCard").innerHTML = `
      <div class="unit-head">
        <span class="unit-glyph" style="background:${def.color}">${def.glyph}</span>
        <div>
          <strong>${def.name}</strong>
          <span>${def.role} · ${selected.side === "player" ? "Bell-keeper" : "Raider"}</span>
        </div>
        <span class="ap" title="Action points">AP ${selected.ap}/2 ${apPips}</span>
      </div>
      <div class="stats">
        <span>HP <b>${selected.hp}/${selected.maxHp}</b></span>
        <span>MOV <b>${def.mov}${selected.slow ? "-1" : ""}</b></span>
        <span>RNG <b>${def.rangeMin}-${def.rangeMax}</b></span>
        <span>SPD <b>${def.spd}</b></span>
      </div>
      <p class="attack-line">⚔ <b>${def.attack.name}</b> — ${def.attack.damage} DMG${
        def.attack.push ? `, push ${def.attack.push}` : ""
      }${def.attack.slow ? ", -1 MOV" : ""}</p>
      ${
        def.skill
          ? `<p class="skill-line">✦ <b>${def.skill.name}</b>${
              selected.cooldown > 0 ? ` <em>(ready in ${selected.cooldown})</em>` : " <em>(ready)</em>"
            } — ${def.skill.note}</p>`
          : ""
      }
      <p class="terrain-line">${terrain.label}: ${terrain.note}</p>`;
  }

  const preview = view.preview;
  const panel = $("previewPanel");
  if (preview && preview.title) {
    panel.className = `panel preview ${preview.ok ? "ok" : "blocked"}`;
    panel.innerHTML = `
      <strong>${preview.title}</strong>
      ${preview.damage != null ? `<span class="preview-damage">${preview.damage} DMG</span>` : ""}
      ${(preview.notes || []).map((n) => `<span class="badge">${n}</span>`).join("")}
      ${preview.reason ? `<span class="reason">${preview.reason}</span>` : ""}`;
  } else {
    panel.className = "panel preview idle";
    panel.innerHTML = `<strong>Preview</strong><span>Hover a raider or tile: exact damage, push arrows and block reasons appear here. Red zones land next turn — step out.</span>`;
  }

  $("logPanel").innerHTML = state.log
    .slice(-3)
    .map((line) => `<div>${line}</div>`)
    .join("");

  const skillBtn = $("skillBtn");
  if (active && active.side === "player") {
    const def = unitDef(active.kind);
    skillBtn.textContent = def.skill
      ? `✦ ${def.skill.name}${active.cooldown > 0 ? ` (${active.cooldown})` : ""} [2]`
      : "✦ Skill [2]";
    skillBtn.disabled = !def.skill || active.cooldown > 0 || active.attackUsed || active.ap < 1;
    skillBtn.classList.toggle("armed", Boolean(view.skillMode));
    $("attackBtn").textContent = `⚔ ${def.attack.name} [1]`;
    $("attackBtn").disabled = active.attackUsed || active.ap < 1;
    $("attackBtn").classList.toggle("armed", !view.skillMode);
    $("endBtn").disabled = false;
  } else {
    skillBtn.disabled = true;
    $("attackBtn").disabled = true;
    $("endBtn").disabled = true;
  }
}

export function showStageModal(state, campaignScore = 0, isFinalStage = false) {
  const score = stageScore(state);
  const victory = state.result === "victory";
  $("modalTitle").textContent = victory
    ? isFinalStage
      ? "THE NINTH BELL RINGS"
      : "STAGE CLEARED"
    : "THE ABBEY FALLS";
  $("modalBody").innerHTML = `
    <p>${state.resultReason}</p>
    <div class="modal-stats">
      <span>Turns used <b>${Math.min(state.turn, state.stage.maxTurns)}/${state.stage.maxTurns}</b></span>
      <span>Turns left <b>${score.turnsLeft}</b></span>
      <span>Keepers survived <b>${score.survivors}/4</b></span>
      <span>Flood kills <b>${score.hazardKills}</b></span>
      <span>Raiders defeated <b>${score.enemiesDefeated}</b></span>
      <span>Stage score <b>${score.total}</b></span>
      <span>Campaign score <b>${campaignScore + (victory ? score.total : 0)}</b></span>
    </div>`;
  $("nextStageBtn").style.display = victory && !isFinalStage ? "" : "none";
  $("restartRunBtn").textContent = victory && isFinalStage ? "Play Again" : "Restart Run";
  $("stageModal").classList.add("open");
}

export function hideStageModal() {
  $("stageModal").classList.remove("open");
}

export function toggleHelp(force = null) {
  const el = $("helpModal");
  const open = force == null ? !el.classList.contains("open") : force;
  el.classList.toggle("open", open);
  return open;
}
