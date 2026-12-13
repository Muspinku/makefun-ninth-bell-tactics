// Packager: copies game/ and screenshots/ into the output directory and
// writes the make.fun dossier exactly as the vendor builder returns it.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const root = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

mkdirSync(outputDir, { recursive: true });
cpSync(join(root, "game"), join(outputDir, "game"), { recursive: true });
cpSync(join(root, "screenshots"), join(outputDir, "screenshots"), { recursive: true });

const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const dossier = buildDossier(outputDir, caps);
const bytes =
  typeof dossier === "string" || dossier instanceof Uint8Array
    ? dossier
    : JSON.stringify(dossier);
writeFileSync(join(outputDir, "dossier.json"), bytes);
console.log(`Wrote ${join(outputDir, "dossier.json")}`);
