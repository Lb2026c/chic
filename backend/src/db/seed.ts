import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./index.js";
import { scene } from "./schema.js";

interface SeedScene {
  code: string;
  name: string;
  category: string;
  formality: number;
  description?: string;
  bundleCode?: string;
  sourceRef?: string;
  sort?: number;
  requiredItems?: string[];
  forbiddenItems?: string[];
  palette?: string[];
  taboos?: unknown[];
  questions?: unknown[];
  weightConfig?: Record<string, number>;
}

const here = dirname(fileURLToPath(import.meta.url));
const scenes = JSON.parse(readFileSync(join(here, "seeds/scenes.json"), "utf-8")) as SeedScene[];

for (const s of scenes) {
  const values = {
    code: s.code,
    name: s.name,
    category: s.category,
    formality: s.formality,
    description: s.description ?? null,
    bundleCode: s.bundleCode ?? null,
    sourceRef: s.sourceRef ?? null,
    sort: s.sort ?? 0,
    status: 1,
    requiredItems: s.requiredItems ?? [],
    forbiddenItems: s.forbiddenItems ?? [],
    palette: s.palette ?? [],
    taboos: s.taboos ?? [],
    questions: s.questions ?? [],
    weightConfig: s.weightConfig ?? null,
  };
  await db
    .insert(scene)
    .values(values)
    .onConflictDoUpdate({ target: scene.code, set: { ...values, updatedAt: new Date() } });
}

console.log(`已写入 ${scenes.length} 个场景（按 code 幂等 upsert）`);
process.exit(0);