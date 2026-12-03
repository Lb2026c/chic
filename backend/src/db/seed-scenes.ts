import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./index.js";
import { scene } from "./schema.js";

interface SeedScene {
  code: string; name: string; category: string; formality: number; description?: string; bundleCode?: string; sourceRef?: string; sort?: number;
  requiredItems?: string[]; forbiddenItems?: string[]; palette?: string[]; taboos?: unknown[]; questions?: unknown[]; weightConfig?: Record<string, number>;
}

/**
 * 启动时补上还没有的场合（按 code），已有的不动，所以手动改过的场合、下架的场合都不会被覆盖。
 * 想把种子里的最新内容强制写回去，仍然用 npm run db:seed。
 */
export function seedMissingScenes(): number {
  const here = dirname(fileURLToPath(import.meta.url));
  const seeds = JSON.parse(readFileSync(join(here, "seeds/scenes.json"), "utf-8")) as SeedScene[];
  let added = 0;
  for (const seed of seeds) {
    const result = db.insert(scene).values({
      code: seed.code, name: seed.name, category: seed.category, formality: seed.formality, description: seed.description ?? null,
      bundleCode: seed.bundleCode ?? null, sourceRef: seed.sourceRef ?? null, sort: seed.sort ?? 0, status: 1,
      requiredItems: seed.requiredItems ?? [], forbiddenItems: seed.forbiddenItems ?? [], palette: seed.palette ?? [],
      taboos: seed.taboos ?? [], questions: seed.questions ?? [], weightConfig: seed.weightConfig ?? null,
    }).onConflictDoNothing({ target: scene.code }).run();
    added += result.changes;
  }
  return added;
}
