// Shared constants for THE NINTH BELL. Pure data, no DOM access.
export const GAME_TITLE = "THE NINTH BELL";
export const TAGLINE =
  "Four bell-keepers hold a flooded abbey: read every raider's intent, shove them into the flood, and ring all three stages clear.";

export const TERRAIN = {
  FLOOR: "floor",
  HIGH: "high",
  PILLAR: "pillar",
  FLOOD: "flood",
};

export const TERRAIN_INFO = {
  floor: { label: "Stone floor", note: "No modifier." },
  high: {
    label: "High ground",
    note: "+25% damage dealt, +1 range for ranged attacks, -2 damage taken from below.",
  },
  pillar: {
    label: "Pillar cover",
    note: "Blocks straight-line shots; units beside a pillar take -50% area damage.",
  },
  flood: {
    label: "Flood hazard",
    note: "Cannot be walked on. A unit pushed in is SWEPT AWAY (the boss takes 12 instead).",
  },
};

export const RULES = {
  apPerActivation: 2,
  skillCooldown: 2,
  highGroundDamageBonus: 0.25,
  highGroundRangeBonus: 1,
  highGroundDefense: 2,
  pillarAoeReduction: 0.5,
  doorwardFrontalReduction: 0.5,
  burningDamage: 2,
  burningTurns: 2,
  bossFloodDamage: 12,
  healBetweenStages: 6,
};

export const SCORE = {
  perTurnLeft: 120,
  perSurvivor: 150,
  perHazardKill: 200,
  perEnemyDefeated: 80,
};
