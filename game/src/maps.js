// Three campaign stages. Terrain legend: . floor, ^ high ground,
// # pillar cover, ~ flood hazard. Pure data, no DOM access.
export const STAGES = [
  {
    id: "flooded-nave",
    name: "Stage 1 · Flooded Nave",
    objective: "Defeat all 4 raiders before turn 8 ends.",
    width: 8,
    height: 8,
    maxTurns: 8,
    rows: [
      "..^....~",
      ".^..#...",
      ".....~~.",
      "...#..~.",
      "....#...",
      ".^....~~",
      "..^..#..",
      "~.......",
    ],
    players: [
      { kind: "mason", x: 1, y: 3 },
      { kind: "sparrow", x: 1, y: 1 },
      { kind: "oilwright", x: 0, y: 5 },
      { kind: "bellringer", x: 1, y: 6 },
    ],
    enemies: [
      { kind: "scurrier", x: 6, y: 1 },
      { kind: "scurrier", x: 6, y: 6 },
      { kind: "doorward", x: 5, y: 3 },
      { kind: "rainmortar", x: 7, y: 4 },
    ],
  },
  {
    id: "bell-court",
    name: "Stage 2 · Bell Court",
    objective: "Defeat all 5 raiders before turn 10 ends.",
    width: 9,
    height: 9,
    maxTurns: 10,
    rows: [
      "..^...#.~",
      ".^....~~.",
      "....#....",
      "..#...~..",
      ".^..#....",
      "....~..#.",
      "..^...~~.",
      ".^..#....",
      "~...^....",
    ],
    players: [
      { kind: "mason", x: 1, y: 4 },
      { kind: "sparrow", x: 2, y: 1 },
      { kind: "oilwright", x: 0, y: 6 },
      { kind: "bellringer", x: 1, y: 7 },
    ],
    enemies: [
      { kind: "scurrier", x: 7, y: 2 },
      { kind: "scurrier", x: 8, y: 6 },
      { kind: "doorward", x: 5, y: 3 },
      { kind: "doorward", x: 5, y: 5 },
      { kind: "rainmortar", x: 8, y: 4 },
    ],
  },
  {
    id: "ninth-bell-roof",
    name: "Stage 3 · Ninth Bell Roof",
    objective: "Defeat the Bell-Thief before turn 12 ends.",
    width: 9,
    height: 9,
    maxTurns: 12,
    rows: [
      ".^...#..~",
      "...~~....",
      "..#...^..",
      ".^..~~#..",
      "....#....",
      "..#~~..^.",
      "....#....",
      ".^....~~.",
      "~..^...#.",
    ],
    players: [
      { kind: "mason", x: 1, y: 4 },
      { kind: "sparrow", x: 1, y: 1 },
      { kind: "oilwright", x: 0, y: 6 },
      { kind: "bellringer", x: 2, y: 7 },
    ],
    enemies: [
      { kind: "bellthief", x: 7, y: 4 },
      { kind: "doorward", x: 5, y: 2 },
      { kind: "doorward", x: 5, y: 5 },
      { kind: "scurrier", x: 7, y: 2 },
      { kind: "scurrier", x: 7, y: 6 },
    ],
  },
];

const LEGEND = { ".": "floor", "^": "high", "#": "pillar", "~": "flood" };

export function terrainGrid(stage) {
  return stage.rows.map((row) => [...row].map((ch) => LEGEND[ch] || "floor"));
}
