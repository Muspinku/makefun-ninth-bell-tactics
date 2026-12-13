// Canvas renderer: 2.5D top-down abbey grid with drop shadows, readable
// overlays that never hide the board, and a distinct vector silhouette
// per unit class. Drawing only; all rules live in rules.js.
import { TERRAIN } from "./config.js";
import { unitDef } from "./units.js";
import { key, livingUnits, terrainAt } from "./rules.js";

export function boardGeometry(state) {
  const tile = Math.floor(Math.min(688 / state.stage.width, 648 / state.stage.height));
  return {
    tile,
    ox: 44,
    oy: 104,
    width: tile * state.stage.width,
    height: tile * state.stage.height,
  };
}

export function tileAtPixel(state, px, py) {
  const g = boardGeometry(state);
  const x = Math.floor((px - g.ox) / g.tile);
  const y = Math.floor((py - g.oy) / g.tile);
  if (x < 0 || y < 0 || x >= state.stage.width || y >= state.stage.height) return null;
  return { x, y };
}

const INTENT_ICON = {
  rush: "»",
  attack: "⚔",
  sweep: "☰",
  mortar: "◎",
  cross: "✚",
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
  }

  draw(state, view = {}) {
    const { ctx } = this;
    const now = view.now || 0;
    this.drawBackdrop(state, now);
    const g = boardGeometry(state);
    this.drawBoard(state, g, view, now);
    this.drawOverlays(state, g, view, now);
    for (const unit of livingUnits(state)) this.drawUnit(state, g, unit, view, now);
    this.drawFx(g, view.fx || [], now);
  }

  drawBackdrop(state, now) {
    const { ctx } = this;
    const grad = ctx.createLinearGradient(0, 0, 1280, 800);
    grad.addColorStop(0, "#16202e");
    grad.addColorStop(0.55, "#1b2a3a");
    grad.addColorStop(1, "#0f2b33");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1280, 800);
    // Abbey arches and a distant bell silhouette behind the board.
    ctx.strokeStyle = "rgba(94, 234, 212, 0.10)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const x = 70 + i * 170;
      ctx.beginPath();
      ctx.moveTo(x, 790);
      ctx.lineTo(x, 300);
      ctx.quadraticCurveTo(x + 70, 150, x + 140, 300);
      ctx.lineTo(x + 140, 790);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(255, 209, 102, 0.07)";
    ctx.beginPath();
    ctx.moveTo(640, 40);
    ctx.quadraticCurveTo(700, 90, 706, 160);
    ctx.lineTo(574, 160);
    ctx.quadraticCurveTo(580, 90, 640, 40);
    ctx.fill();
    // Drifting rain streaks.
    ctx.strokeStyle = "rgba(165, 243, 252, 0.13)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 46; i++) {
      const x = ((i * 173 + now * 0.05) % 1280);
      const y = ((i * 211 + now * 0.22) % 800);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 5, y + 16);
      ctx.stroke();
    }
    void state;
  }

  drawBoard(state, g, view, now) {
    const { ctx } = this;
    // Board plinth with drop shadow.
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(g.ox - 8, g.oy - 4, g.width + 20, g.height + 24);
    ctx.fillStyle = "#243447";
    ctx.fillRect(g.ox - 12, g.oy - 12, g.width + 24, g.height + 24);
    ctx.strokeStyle = "#5eead4";
    ctx.lineWidth = 2;
    ctx.strokeRect(g.ox - 12, g.oy - 12, g.width + 24, g.height + 24);

    for (let y = 0; y < state.stage.height; y++) {
      for (let x = 0; x < state.stage.width; x++) {
        const px = g.ox + x * g.tile;
        const py = g.oy + y * g.tile;
        const terrain = terrainAt(state, x, y);
        if (terrain === TERRAIN.FLOOD) this.drawFlood(px, py, g.tile, now, x, y);
        else if (terrain === TERRAIN.HIGH) this.drawHigh(px, py, g.tile);
        else if (terrain === TERRAIN.PILLAR) this.drawPillar(px, py, g.tile);
        else {
          ctx.fillStyle = (x + y) % 2 === 0 ? "#33465e" : "#2c3f55";
          ctx.fillRect(px, py, g.tile, g.tile);
          ctx.fillStyle = "rgba(255,255,255,0.045)";
          ctx.fillRect(px, py, g.tile, 5);
        }
        ctx.strokeStyle = "rgba(10, 18, 28, 0.55)";
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, g.tile - 1, g.tile - 1);
      }
    }
    // Burning tiles.
    for (const tile of state.burningTiles) {
      const px = g.ox + tile.x * g.tile;
      const py = g.oy + tile.y * g.tile;
      ctx.fillStyle = "rgba(255, 107, 53, 0.42)";
      ctx.fillRect(px + 3, py + 3, g.tile - 6, g.tile - 6);
      ctx.fillStyle = "#ffd166";
      ctx.font = `bold ${Math.max(18, g.tile * 0.34)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const flicker = Math.sin(now / 130 + tile.x * 2 + tile.y) * 2;
      ctx.fillText("♨", px + g.tile / 2, py + g.tile / 2 + flicker);
    }
    void view;
  }

  drawFlood(px, py, tile, now, x, y) {
    const { ctx } = this;
    const grad = ctx.createLinearGradient(px, py, px, py + tile);
    grad.addColorStop(0, "#0e7490");
    grad.addColorStop(1, "#155e75");
    ctx.fillStyle = grad;
    ctx.fillRect(px, py, tile, tile);
    ctx.strokeStyle = "rgba(165, 243, 252, 0.75)";
    ctx.lineWidth = 2.5;
    for (let row = 0; row < 3; row++) {
      const wy = py + tile * (0.28 + row * 0.24) + Math.sin(now / 420 + x + y + row) * 2;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const wx = px + (tile / 4) * i;
        const yy = wy + Math.sin(i * 1.7 + now / 300) * 3;
        if (i === 0) ctx.moveTo(wx, yy);
        else ctx.lineTo(wx, yy);
      }
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(236, 254, 255, 0.9)";
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("FLOOD", px + tile / 2, py + tile - 9);
  }

  drawHigh(px, py, tile) {
    const { ctx } = this;
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(px + 4, py + 8, tile - 4, tile - 4);
    ctx.fillStyle = "#8a6d3b";
    ctx.fillRect(px + 2, py + 2, tile - 4, tile - 8);
    ctx.fillStyle = "#c9a45c";
    ctx.fillRect(px + 2, py + 2, tile - 4, tile * 0.62);
    ctx.strokeStyle = "#ffe8a3";
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 3, py + 3, tile - 6, tile - 10);
    ctx.fillStyle = "#3b2c12";
    ctx.font = `bold ${Math.max(17, tile * 0.3)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("▲▲", px + tile / 2, py + tile * 0.34);
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.fillText("+25%", px + tile / 2, py + tile * 0.72);
  }

  drawPillar(px, py, tile) {
    const { ctx } = this;
    ctx.fillStyle = "#223349";
    ctx.fillRect(px, py, tile, tile);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath();
    ctx.ellipse(px + tile / 2, py + tile * 0.86, tile * 0.34, tile * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    const w = tile * 0.46;
    const x0 = px + (tile - w) / 2;
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(x0, py + tile * 0.14, w, tile * 0.7);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(x0, py + tile * 0.14, w * 0.38, tile * 0.7);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(x0 - 5, py + tile * 0.07, w + 10, tile * 0.12);
    ctx.fillRect(x0 - 5, py + tile * 0.8, w + 10, tile * 0.11);
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 2;
    ctx.strokeRect(x0, py + tile * 0.14, w, tile * 0.7);
  }

  drawOverlays(state, g, view, now) {
    const { ctx } = this;
    // Telegraph danger zones first: translucent red, board stays readable.
    for (const telegraph of state.telegraphs) {
      for (const tile of telegraph.tiles) {
        const px = g.ox + tile.x * g.tile;
        const py = g.oy + tile.y * g.tile;
        const pulse = 0.3 + Math.sin(now / 240) * 0.08;
        ctx.fillStyle = `rgba(229, 56, 76, ${pulse})`;
        ctx.fillRect(px + 2, py + 2, g.tile - 4, g.tile - 4);
        ctx.strokeStyle = "#ff5964";
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 5]);
        ctx.strokeRect(px + 3, py + 3, g.tile - 6, g.tile - 6);
        ctx.setLineDash([]);
        ctx.fillStyle = "#ffe4e6";
        ctx.font = `bold ${Math.max(18, g.tile * 0.32)}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("!", px + g.tile / 2, py + g.tile * 0.3);
      }
    }
    // Attack range: translucent red wash on every tile in weapon reach,
    // drawn under the move wash so overlaps stay readable.
    if (view.attackTiles) {
      for (const tile of view.attackTiles) {
        const px = g.ox + tile.x * g.tile;
        const py = g.oy + tile.y * g.tile;
        ctx.fillStyle = "rgba(244, 63, 94, 0.20)";
        ctx.fillRect(px + 2, py + 2, g.tile - 4, g.tile - 4);
        ctx.strokeStyle = "rgba(255, 89, 100, 0.55)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px + 3, py + 3, g.tile - 6, g.tile - 6);
      }
    }
    // Movement range: cyan wash plus a dot, never opaque.
    if (view.moveTiles) {
      for (const node of view.moveTiles.values()) {
        const px = g.ox + node.x * g.tile;
        const py = g.oy + node.y * g.tile;
        ctx.fillStyle = "rgba(34, 211, 238, 0.26)";
        ctx.fillRect(px + 2, py + 2, g.tile - 4, g.tile - 4);
        ctx.strokeStyle = "rgba(103, 232, 249, 0.85)";
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 3, py + 3, g.tile - 6, g.tile - 6);
        ctx.fillStyle = "rgba(224, 254, 255, 0.95)";
        ctx.beginPath();
        ctx.arc(px + g.tile / 2, py + g.tile / 2, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Area skill preview.
    if (view.areaPreview?.ok) {
      for (const tile of view.areaPreview.tiles) {
        const px = g.ox + tile.x * g.tile;
        const py = g.oy + tile.y * g.tile;
        ctx.fillStyle = "rgba(255, 123, 84, 0.34)";
        ctx.fillRect(px + 2, py + 2, g.tile - 4, g.tile - 4);
        ctx.strokeStyle = "#ffb59e";
        ctx.lineWidth = 2.5;
        ctx.strokeRect(px + 3, py + 3, g.tile - 6, g.tile - 6);
      }
    }
    // Attackable enemies get a red corner bracket.
    if (view.attackTargetIds) {
      for (const unit of livingUnits(state, "enemy")) {
        if (!view.attackTargetIds.has(unit.id)) continue;
        const px = g.ox + unit.x * g.tile;
        const py = g.oy + unit.y * g.tile;
        ctx.strokeStyle = "#ff5964";
        ctx.lineWidth = 4;
        const c = g.tile * 0.26;
        for (const [cx, cy, dx, dy] of [
          [px + 4, py + 4, 1, 1],
          [px + g.tile - 4, py + 4, -1, 1],
          [px + 4, py + g.tile - 4, 1, -1],
          [px + g.tile - 4, py + g.tile - 4, -1, -1],
        ]) {
          ctx.beginPath();
          ctx.moveTo(cx + dx * c, cy);
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx, cy + dy * c);
          ctx.stroke();
        }
      }
    }
    // Knockback arrow from the preview.
    if (view.preview?.ok && view.preview.pushDir && view.hoverUnit) {
      const target = view.hoverUnit;
      const dir = view.preview.pushDir;
      const steps = view.preview.push || 1;
      const x0 = g.ox + (target.x + 0.5) * g.tile;
      const y0 = g.oy + (target.y + 0.5) * g.tile;
      const x1 = x0 + dir.x * g.tile * steps;
      const y1 = y0 + dir.y * g.tile * steps;
      ctx.strokeStyle = "#ffd166";
      ctx.fillStyle = "#ffd166";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      const angle = Math.atan2(y1 - y0, x1 - x0);
      ctx.beginPath();
      ctx.moveTo(x1 + Math.cos(angle) * 16, y1 + Math.sin(angle) * 16);
      ctx.lineTo(x1 + Math.cos(angle + 2.5) * 15, y1 + Math.sin(angle + 2.5) * 15);
      ctx.lineTo(x1 + Math.cos(angle - 2.5) * 15, y1 + Math.sin(angle - 2.5) * 15);
      ctx.closePath();
      ctx.fill();
    }
    // Hover and keyboard cursor.
    const mark = (tile, color, width) => {
      if (!tile) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.strokeRect(
        g.ox + tile.x * g.tile + 2,
        g.oy + tile.y * g.tile + 2,
        g.tile - 4,
        g.tile - 4,
      );
    };
    mark(view.hover, "rgba(255,255,255,0.85)", 2.5);
    mark(view.cursor, "#ffffff", 3.5);
    void key;
  }

  drawUnit(state, g, unit, view, now) {
    const { ctx } = this;
    const def = unitDef(unit.kind);
    const cx = g.ox + (unit.x + 0.5) * g.tile;
    const cy = g.oy + (unit.y + 0.5) * g.tile;
    const r = g.tile * 0.34;
    const isActive = view.activeId === unit.id;
    const isSelected = view.selectedId === unit.id;

    // Ground shadow and faction ring.
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.95, r * 1.05, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = unit.side === "player" ? "#ffd166" : "#ff5964";
    ctx.lineWidth = isSelected ? 5 : 3;
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.82, r * 1.02, r * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (isActive) {
      const pulse = 1 + Math.sin(now / 200) * 0.08;
      ctx.strokeStyle = "rgba(255, 232, 163, 0.95)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.28 * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineJoin = "round";
    this.drawSilhouette(unit, def, r);
    ctx.restore();

    // Class glyph badge.
    ctx.fillStyle = "#101c2a";
    ctx.beginPath();
    ctx.arc(cx - r * 0.92, cy - r * 0.92, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(def.glyph, cx - r * 0.92, cy - r * 0.9);

    // Enemy intent icon.
    if (unit.side === "enemy" && unit.intent) {
      ctx.fillStyle = "#7f1d2d";
      ctx.beginPath();
      ctx.arc(cx + r * 0.95, cy - r * 0.95, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffb3c1";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px system-ui, sans-serif";
      ctx.fillText(INTENT_ICON[unit.intent] || "!", cx + r * 0.95, cy - r * 0.93);
    }

    // HP bar with exact numbers.
    const barW = g.tile * 0.84;
    const barX = cx - barW / 2;
    const barY = g.oy + (unit.y + 1) * g.tile - 17;
    ctx.fillStyle = "rgba(5, 10, 18, 0.82)";
    ctx.fillRect(barX - 2, barY - 2, barW + 4, 17);
    ctx.fillStyle = "#3f1d2b";
    ctx.fillRect(barX, barY, barW, 8);
    ctx.fillStyle = unit.side === "player" ? "#4ade80" : "#fb7185";
    ctx.fillRect(barX, barY, barW * Math.max(0, unit.hp / unit.maxHp), 8);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${unit.hp}/${unit.maxHp}`, cx, barY + 4.5);

    // AP pips for the active keeper.
    if (unit.side === "player") {
      for (let i = 0; i < 3; i++) {
        if (i >= Math.max(2, unit.ap)) break;
        ctx.fillStyle = i < unit.ap ? "#22d3ee" : "rgba(148,163,184,0.5)";
        ctx.beginPath();
        ctx.arc(cx - 14 + i * 14, g.oy + unit.y * g.tile + 11, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (unit.burning > 0) {
      ctx.fillStyle = "#ffb59e";
      ctx.font = "bold 17px system-ui, sans-serif";
      ctx.fillText("♨", cx + r * 0.7, cy + r * 0.55);
    }
    if (unit.slow > 0) {
      ctx.fillStyle = "#a5f3fc";
      ctx.font = "bold 15px system-ui, sans-serif";
      ctx.fillText("-1 MOV", cx, cy - r * 1.28);
    }
    void state;
  }

  drawSilhouette(unit, def, r) {
    const { ctx } = this;
    const main = def.color;
    const dark = "#17263a";
    ctx.strokeStyle = dark;
    ctx.lineWidth = 3;
    const head = (x, y, rad, fill = "#f6d7b0") => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    switch (unit.kind) {
      case "mason": {
        ctx.fillStyle = main;
        ctx.fillRect(-r * 0.72, -r * 0.35, r * 1.44, r * 1.25);
        ctx.strokeRect(-r * 0.72, -r * 0.35, r * 1.44, r * 1.25);
        head(0, -r * 0.72, r * 0.42);
        ctx.strokeStyle = "#8a5a2b";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(r * 0.55, r * 0.55);
        ctx.lineTo(r * 1.05, -r * 0.55);
        ctx.stroke();
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(r * 0.72, -r * 1.02, r * 0.72, r * 0.5);
        ctx.strokeStyle = dark;
        ctx.lineWidth = 3;
        ctx.strokeRect(r * 0.72, -r * 1.02, r * 0.72, r * 0.5);
        break;
      }
      case "sparrow": {
        ctx.fillStyle = main;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.15);
        ctx.lineTo(r * 0.78, r * 0.95);
        ctx.lineTo(-r * 0.78, r * 0.95);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        head(0, -r * 0.62, r * 0.36);
        ctx.strokeStyle = "#7c4a21";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(r * 0.72, 0, r * 0.72, -1.15, 1.15);
        ctx.stroke();
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(r * 0.25, 0);
        ctx.lineTo(r * 1.25, 0);
        ctx.stroke();
        break;
      }
      case "oilwright": {
        ctx.fillStyle = main;
        ctx.beginPath();
        ctx.arc(0, r * 0.18, r * 0.82, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        head(0, -r * 0.78, r * 0.38);
        ctx.fillStyle = "#155e75";
        ctx.beginPath();
        ctx.arc(r * 0.78, r * 0.42, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.arc(r * 0.78, r * 0.3, r * 0.18, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case "bellringer": {
        ctx.fillStyle = main;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.18);
        ctx.quadraticCurveTo(r * 0.85, -r * 0.55, r * 0.9, r * 0.55);
        ctx.lineTo(-r * 0.9, r * 0.55);
        ctx.quadraticCurveTo(-r * 0.85, -r * 0.55, 0, -r * 1.18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#8a6d3b";
        ctx.fillRect(-r * 0.95, r * 0.5, r * 1.9, r * 0.24);
        ctx.strokeRect(-r * 0.95, r * 0.5, r * 1.9, r * 0.24);
        head(0, -r * 0.28, r * 0.34);
        ctx.fillStyle = "#fff7d6";
        ctx.beginPath();
        ctx.arc(0, r * 0.92, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
      }
      case "scurrier": {
        ctx.fillStyle = main;
        ctx.beginPath();
        ctx.ellipse(0, r * 0.35, r * 0.95, r * 0.58, -0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        head(-r * 0.72, -r * 0.28, r * 0.36, "#d8b4a6");
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.moveTo(-r * 1.05, r * 0.25);
        ctx.lineTo(-r * 1.45, r * 0.62);
        ctx.lineTo(-r * 0.82, r * 0.58);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case "doorward": {
        ctx.fillStyle = main;
        ctx.fillRect(-r * 0.88, -r * 1.05, r * 1.76, r * 2.0);
        ctx.strokeRect(-r * 0.88, -r * 1.05, r * 1.76, r * 2.0);
        ctx.strokeStyle = "rgba(23,38,58,0.75)";
        ctx.lineWidth = 3;
        for (const fx of [-0.45, 0, 0.45]) {
          ctx.beginPath();
          ctx.moveTo(r * fx, -r * 1.0);
          ctx.lineTo(r * fx, r * 0.9);
          ctx.stroke();
        }
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.arc(r * 0.55, 0, r * 0.16, 0, Math.PI * 2);
        ctx.fill();
        head(0, -r * 0.62, r * 0.34, "#cbb7d9");
        break;
      }
      case "rainmortar": {
        ctx.strokeStyle = dark;
        ctx.lineWidth = 6;
        for (const [lx, ly] of [[-0.8, 0.95], [0.8, 0.95], [0, 1.0]]) {
          ctx.beginPath();
          ctx.moveTo(0, r * 0.25);
          ctx.lineTo(r * lx, r * ly);
          ctx.stroke();
        }
        ctx.save();
        ctx.rotate(-0.65);
        ctx.fillStyle = main;
        ctx.fillRect(-r * 0.3, -r * 1.25, r * 0.6, r * 1.35);
        ctx.strokeStyle = dark;
        ctx.lineWidth = 3;
        ctx.strokeRect(-r * 0.3, -r * 1.25, r * 0.6, r * 1.35);
        ctx.fillStyle = "#2e1065";
        ctx.beginPath();
        ctx.ellipse(0, -r * 1.25, r * 0.3, r * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        head(r * 0.62, -r * 0.55, r * 0.32, "#d8b4a6");
        break;
      }
      case "bellthief": {
        ctx.fillStyle = main;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.35);
        ctx.quadraticCurveTo(r * 1.05, -r * 0.6, r * 1.05, r * 0.62);
        ctx.lineTo(-r * 1.05, r * 0.62);
        ctx.quadraticCurveTo(-r * 1.05, -r * 0.6, 0, -r * 1.35);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const x = -r * 0.7 + i * r * 0.35;
          ctx.moveTo(x, -r * 1.18);
          ctx.lineTo(x + r * 0.16, -r * 1.55);
          ctx.lineTo(x + r * 0.32, -r * 1.18);
        }
        ctx.fill();
        ctx.stroke();
        head(0, -r * 0.35, r * 0.4, "#e7c8c8");
        ctx.fillStyle = "#450a1a";
        ctx.fillRect(-r * 0.5, r * 0.18, r * 1.0, r * 0.2);
        break;
      }
      default: {
        ctx.fillStyle = main;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  drawFx(g, fx, now) {
    const { ctx } = this;
    for (const item of fx) {
      const age = now - item.born;
      const life = item.life || 1600;
      if (age > life) continue;
      const t = age / life;
      const rawX = g.ox + (item.x + 0.5) * g.tile;
      const x = Math.min(Math.max(rawX, 150), 650);
      const y = g.oy + (item.y + 0.32) * g.tile - t * 34;
      ctx.save();
      ctx.globalAlpha = item.sticky ? 1 : Math.max(0, 1 - t * t);
      ctx.font = `900 ${item.size || 30}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(5, 10, 18, 0.9)";
      ctx.strokeText(item.text, x, y);
      ctx.fillStyle = item.color || "#ffffff";
      ctx.fillText(item.text, x, y);
      ctx.restore();
    }
  }
}
