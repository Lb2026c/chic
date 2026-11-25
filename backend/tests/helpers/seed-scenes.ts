// 测试用：把场景种子写进临时数据库。不能直接 import src/db/seed.ts，它最后会 process.exit。
interface SeedScene {
  code: string; name: string; category: string; formality: number; description?: string; bundleCode?: string; sourceRef?: string; sort?: number;
  requiredItems?: string[]; forbiddenItems?: string[]; palette?: string[]; taboos?: unknown[]; questions?: unknown[]; weightConfig?: Record<string, number>;
}

export async function seedScenes(): Promise<void> {
  const { db } = await import("../../src/db/index.js");
  const { scene } = await import("../../src/db/schema.js");
  const scenes = (await import("../../src/db/seeds/scenes.json", { with: { type: "json" } })).default as SeedScene[];
  for (const item of scenes) {
    db.insert(scene).values({
      code: item.code, name: item.name, category: item.category, formality: item.formality, description: item.description ?? null,
      bundleCode: item.bundleCode ?? null, sourceRef: item.sourceRef ?? null, sort: item.sort ?? 0, status: 1,
      requiredItems: item.requiredItems ?? [], forbiddenItems: item.forbiddenItems ?? [], palette: item.palette ?? [],
      taboos: item.taboos ?? [], questions: item.questions ?? [], weightConfig: item.weightConfig ?? null,
    }).onConflictDoUpdate({ target: scene.code, set: { status: 1 } }).run();
  }
}
