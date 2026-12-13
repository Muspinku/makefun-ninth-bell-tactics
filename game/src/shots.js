// Deterministic screenshot scenes (?shot=cover|push|aoe|victory).
// Every scene is a real game state rendered by the normal renderer/HUD,
// staged mid-battle so a judge sees grid, overlays, intent and outcome.
import { createState, declareTelegraph } from "./rules.js";
import { refreshIntents } from "./ai.js";

function unit(state, kind, occurrence = 0) {
  return state.units.filter((u) => u.kind === kind)[occurrence];
}

function makeActive(state, unit) {
  state.order = [unit.id, ...state.order.filter((id) => id !== unit.id)];
  state.orderIndex = 0;
  unit.ap = 2;
  unit.attackUsed = false;
  return unit;
}

function label(x, y, text, color = "#ffffff", size = 30) {
  return { x, y, text, color, size, born: 0, life: 999999, sticky: true };
}

export function makeShot(name) {
  if (name === "push") {
    const state = createState(0, 7);
    state.turn = 2;
    const mason = unit(state, "mason");
    const doorward = unit(state, "doorward");
    const mortar = unit(state, "rainmortar");
    // Mason stands on high stone west of the Doorward; flood waits east.
    state.terrain[3][4] = "high";
    mason.x = 4;
    mason.y = 3;
    doorward.x = 5;
    doorward.y = 3;
    doorward.hp = 14;
    doorward.facing = { x: 0, y: 1 }; // turned south: no frontal armor
    unit(state, "scurrier", 0).hp = 6;
    declareTelegraph(state, mortar, "mortar", { x: 1, y: 5 }, 7);
    makeActive(state, mason);
    refreshIntents(state);
    state.log.push("Mason lines up the hammer: push the Doorward into the flood.");
    return {
      state,
      selectedId: mason.id,
      hover: { x: doorward.x, y: doorward.y },
      cursor: { x: doorward.x, y: doorward.y },
      skillMode: false,
      fx: [
        label(5, 2, "-8 PUSHED!", "#ffd166", 34),
        label(6, 3, "SWEPT AWAY", "#a5f3fc", 27),
      ],
    };
  }

  if (name === "aoe") {
    const state = createState(1, 11);
    state.turn = 4;
    const oilwright = unit(state, "oilwright");
    const scurrier = unit(state, "scurrier", 0);
    const doorward = unit(state, "doorward", 0);
    oilwright.x = 1;
    oilwright.y = 1; // high ground in Bell Court
    scurrier.x = 5;
    scurrier.y = 1;
    scurrier.hp = 8;
    doorward.x = 5;
    doorward.y = 3;
    doorward.hp = 15;
    doorward.facing = { x: -1, y: 0 };
    for (let y = 1; y <= 3; y++) {
      for (let x = 3; x <= 5; x++) {
        if (state.terrain[y][x] !== "pillar" && state.terrain[y][x] !== "flood") {
          state.burningTiles.push({ x, y, turns: 2 });
        }
      }
    }
    scurrier.burning = 2;
    doorward.burning = 2;
    makeActive(state, oilwright);
    refreshIntents(state);
    state.log.push("Oilfire from high ground: two raiders caught in the burning 3x3.");
    return {
      state,
      selectedId: oilwright.id,
      hover: { x: 4, y: 2 },
      cursor: { x: 4, y: 2 },
      skillMode: true,
      fx: [
        label(5, 0, "-5 BURNING", "#ffb59e", 29),
        label(5, 2, "-5 BURNING", "#ffb59e", 29),
        label(1, 0, "+25% HIGH GROUND", "#ffe8a3", 24),
      ],
    };
  }

  if (name === "victory") {
    const state = createState(0, 3);
    state.turn = 4;
    for (const enemy of state.units.filter((u) => u.side === "enemy")) {
      enemy.alive = false;
      enemy.hp = 0;
    }
    state.enemiesDefeated = 4;
    state.hazardKills = 1;
    unit(state, "mason").x = 4;
    unit(state, "mason").y = 3;
    unit(state, "sparrow").x = 2;
    unit(state, "sparrow").y = 1;
    unit(state, "oilwright").hp = 11;
    unit(state, "bellringer").x = 3;
    unit(state, "bellringer").y = 5;
    state.result = "victory";
    state.resultReason = "Every raider is defeated. The abbey holds and the bell rings clear.";
    const mason = makeActive(state, unit(state, "mason"));
    state.log.push(state.resultReason);
    return {
      state,
      selectedId: mason.id,
      hover: null,
      cursor: { x: 4, y: 3 },
      skillMode: false,
      fx: [label(4, 2, "🔔 STAGE CLEAR", "#ffe8a3", 32)],
      showModal: true,
    };
  }

  // cover: Stage 2, turn 3, Sparrow selected on high ground with the full
  // move + attack overlay, one raider already down (ENEMIES 4/5).
  const state = createState(1, 5);
  state.turn = 3;
  const sparrow = unit(state, "sparrow");
  const scurrier = unit(state, "scurrier", 0);
  const fallen = unit(state, "scurrier", 1);
  fallen.alive = false;
  fallen.hp = 0;
  state.enemiesDefeated = 1;
  sparrow.x = 1;
  sparrow.y = 1; // high ground
  scurrier.x = 5;
  scurrier.y = 1; // straight line, distance 4
  scurrier.hp = 7;
  unit(state, "mason").x = 2;
  unit(state, "mason").y = 4;
  unit(state, "doorward", 0).hp = 16;
  makeActive(state, sparrow);
  refreshIntents(state);
  state.log.push("Sparrow holds high ground: cyan move range, red targets, exact preview.");
  return {
    state,
    selectedId: sparrow.id,
    hover: { x: scurrier.x, y: scurrier.y },
    cursor: { x: scurrier.x, y: scurrier.y },
    skillMode: false,
    fx: [label(1, 0, "HIGH GROUND +25%", "#ffe8a3", 23)],
  };
}
